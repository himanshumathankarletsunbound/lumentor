import { NextRequest, NextResponse } from "next/server";
import {
  authorizationErrorAsync,
  getSessionUserAsync,
} from "../../../lib/auth/server";
import { prisma } from "../../../lib/db/prisma";
import { ensureServerPersistence } from "../../../lib/db/server-initialization";

function serializeEmployee<
  T extends {
    fixedPay: { toString(): string };
    variablePay: { toString(): string };
    tdsPercent: { toString(): string } | null;
  },
>(employee: T) {
  return {
    ...employee,
    fixedPay: Number(employee.fixedPay),
    variablePay: Number(employee.variablePay),
    tdsPercent:
      employee.tdsPercent === null ? null : Number(employee.tdsPercent),
  };
}

function compensationAmount(value: unknown, label: string): number {
  if (value === null || value === undefined || String(value).trim() === "") {
    throw new Error(`${label} is required.`);
  }
  const amount = Number(value);
  if (!Number.isFinite(amount) || amount < 0 || amount > 9_999_999_999.99) {
    throw new Error(`${label} must be a valid non-negative amount.`);
  }
  return Math.round(amount * 100) / 100;
}

export async function GET(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(req, "employee_records", "view");
  if (denied) return denied;
  const user = await getSessionUserAsync(req);
  const employees = await prisma.employee.findMany({
    where: user?.employeeId
      ? { id: user.employeeId }
      : user?.role === "EMPLOYEE"
        ? { userId: user.id }
        : undefined,
    include: { branch: { select: { name: true } } },
    orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
  });
  return NextResponse.json({
    success: true,
    employees: employees.map(serializeEmployee),
  });
}

export async function POST(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(
    req,
    "employee_records",
    "create",
  );
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const firstName = String(body.firstName || "").trim();
  const lastName = String(body.lastName || "").trim();
  const email = String(body.email || "")
    .trim()
    .toLowerCase();
  if (!firstName || !lastName || !email.includes("@"))
    return NextResponse.json(
      {
        success: false,
        error: "First name, last name, and a valid email are required.",
      },
      { status: 400 },
    );
  if (
    await prisma.employee.findUnique({ where: { email }, select: { id: true } })
  ) {
    return NextResponse.json(
      {
        success: false,
        error: "An employee record already exists for this work email.",
      },
      { status: 409 },
    );
  }
  try {
    const employeeCode = `LU-EMP-${new Date().getUTCFullYear()}-${Math.floor(100000 + Math.random() * 900000)}`;
    const employee = await prisma.employee.create({
      data: {
        employeeCode,
        firstName,
        lastName,
        email,
        phone: String(body.phone || "").trim() || null,
        department: String(body.department || "").trim() || null,
        jobTitle: String(body.jobTitle || "").trim() || null,
        branchId: body.branchId || null,
        startDate: body.startDate ? new Date(body.startDate) : null,
        fixedPay: Number(body.fixedPay || 0),
        variablePay: Number(body.variablePay || 0),
        tdsEnabled: Boolean(body.tdsEnabled),
        tdsPercent: body.tdsEnabled ? Number(body.tdsPercent || 0) : null,
      },
      include: { branch: { select: { name: true } } },
    });
    return NextResponse.json(
      { success: true, employee: serializeEmployee(employee) },
      { status: 201 },
    );
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error ? error.message : "Unable to create employee.",
      },
      { status: 400 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(
    req,
    "employee_records",
    "edit",
  );
  if (denied) return denied;

  const actor = await getSessionUserAsync(req);
  const body = await req.json().catch(() => ({}));
  const id = String(body.id || "").trim();
  if (!id) {
    return NextResponse.json(
      { success: false, error: "Employee ID is required." },
      { status: 400 },
    );
  }
  if (typeof body.tdsEnabled !== "boolean") {
    return NextResponse.json(
      { success: false, error: "TDS applicability must be selected." },
      { status: 400 },
    );
  }

  try {
    const fixedPay = compensationAmount(body.fixedPay, "Fixed salary");
    const variablePay = compensationAmount(body.variablePay, "Variable salary");
    if (
      body.tdsEnabled &&
      (body.tdsPercent === null ||
        body.tdsPercent === undefined ||
        String(body.tdsPercent).trim() === "")
    ) {
      return NextResponse.json(
        { success: false, error: "Enter the TDS percentage." },
        { status: 400 },
      );
    }
    const tdsPercent = body.tdsEnabled ? Number(body.tdsPercent) : null;
    if (
      body.tdsEnabled &&
      (!Number.isFinite(tdsPercent) || tdsPercent! < 0 || tdsPercent! > 100)
    ) {
      return NextResponse.json(
        {
          success: false,
          error: "TDS percentage must be between 0 and 100.",
        },
        { status: 400 },
      );
    }

    const existing = await prisma.employee.findUnique({
      where: { id },
      select: { id: true, firstName: true, lastName: true },
    });
    if (!existing) {
      return NextResponse.json(
        { success: false, error: "Employee record not found." },
        { status: 404 },
      );
    }

    const employee = await prisma.$transaction(async (transaction) => {
      const updated = await transaction.employee.update({
        where: { id },
        data: {
          fixedPay,
          variablePay,
          tdsEnabled: body.tdsEnabled,
          tdsPercent:
            tdsPercent === null ? null : Math.round(tdsPercent * 100) / 100,
        },
        include: { branch: { select: { name: true } } },
      });
      if (actor) {
        await transaction.auditEvent.create({
          data: {
            userId: actor.id,
            action: "EMPLOYEE_COMPENSATION_UPDATED",
            entityType: "Employee",
            entityId: id,
            details: `Updated employee compensation for ${existing.firstName} ${existing.lastName}: fixed salary ₹${fixedPay.toFixed(2)}, variable salary ₹${variablePay.toFixed(2)}, TDS ${body.tdsEnabled ? `${tdsPercent}%` : "not applicable"}.`,
            branchId: updated.branchId,
          },
        });
      }
      return updated;
    });

    return NextResponse.json({
      success: true,
      employee: serializeEmployee(employee),
      message: "Employee earnings settings updated.",
    });
  } catch (error) {
    return NextResponse.json(
      {
        success: false,
        error:
          error instanceof Error
            ? error.message
            : "Unable to update employee earnings settings.",
      },
      { status: 400 },
    );
  }
}

export async function DELETE(req: NextRequest) {
  await ensureServerPersistence();
  const scope = req.nextUrl.searchParams.get("scope") || "employee";
  const denied = await authorizationErrorAsync(req, "employee_records", "edit");
  if (denied) return denied;

  if (scope !== "employee") {
    return NextResponse.json(
      { success: false, error: "Use System Settings to permanently remove archived employees." },
      { status: 400 },
    );
  }

  const id = String(req.nextUrl.searchParams.get("id") || "").trim();
  if (!id) {
    return NextResponse.json({ success: false, error: "Employee ID is required." }, { status: 400 });
  }
  const existing = await prisma.employee.findUnique({
    where: { id },
    select: { id: true, firstName: true, lastName: true, employeeCode: true, branchId: true },
  });
  if (!existing) {
    return NextResponse.json({ success: false, error: "Employee record not found." }, { status: 404 });
  }

  const actor = await getSessionUserAsync(req);
  await prisma.$transaction(async (transaction) => {
    await transaction.employee.update({
      where: { id },
      data: { status: "INACTIVE" },
    });
    if (actor) {
      await transaction.auditEvent.create({
        data: {
          userId: actor.id,
          action: "EMPLOYEE_ARCHIVED",
          entityType: "Employee",
          entityId: id,
          details: `Archived employee ${existing.firstName} ${existing.lastName} (${existing.employeeCode}). Historical attendance, leave, and employee payroll-line records were retained; any linked platform user was retained.`,
          branchId: existing.branchId,
        },
      });
    }
  });
  return NextResponse.json({
    success: true,
    message: `Employee ${existing.firstName} ${existing.lastName} was archived. Historical records were retained.`,
  });
}
