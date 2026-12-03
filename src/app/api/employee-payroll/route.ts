import { NextRequest, NextResponse } from "next/server";
import { prisma } from "../../../lib/db/prisma";
import {
  authorizationErrorAsync,
  getSessionUserAsync,
} from "../../../lib/auth/server";
import { calculateEmployeePayrollLine } from "../../../lib/payroll/employee-calculation";

const approvedStatuses = ["APPROVED", "LOCKED", "PAID"] as const;

type EmployeePayrollInput = {
  variablePercent?: unknown;
  variableAmount?: unknown;
  bonusAmount?: unknown;
};

function nonNegativeNumber(value: unknown, field: string): number {
  const number = Number(value || 0);
  if (!Number.isFinite(number) || number < 0) {
    throw new Error(`${field} must be a non-negative number.`);
  }
  return number;
}

function validMonth(value: unknown): value is string {
  return /^\d{4}-\d{2}$/.test(String(value || ""));
}

function monthRange(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  return {
    start: new Date(Date.UTC(year, monthNumber - 1, 1)),
    end: new Date(Date.UTC(year, monthNumber, 1)),
  };
}

function displayPayrollId(id: string, month: string): string {
  return `EP-${month.replace("-", "")}-${id.slice(0, 8).toUpperCase()}`;
}

type BatchWithLines = Awaited<
  ReturnType<typeof prisma.employeePayrollBatch.findFirst>
> & {
  lines?: Array<{
    id: string;
    employeeId: string;
    totalWorkingDays: number;
    daysWorked: number;
    leaveDays: { toString(): string };
    halfDays: number;
    fixedSalary: { toString(): string };
    variablePercent: { toString(): string };
    variableAmount: { toString(): string };
    additionalPayment: { toString(): string };
    bonusAmount: { toString(): string };
    tdsPercent: { toString(): string } | null;
    tdsAmount: { toString(): string };
    variablePay: { toString(): string };
    totalPayable: { toString(): string };
    employee: {
      employeeCode: string;
      firstName: string;
      lastName: string;
      tdsEnabled: boolean;
      tdsPercent: { toString(): string } | null;
      user: { mentorId: string | null } | null;
    };
  }>;
};

function serializeBatch(
  batch: NonNullable<BatchWithLines>,
  mentorPayouts: Map<string, number>,
) {
  const lines = (batch.lines || []).map((line) => {
    const mentorId = line.employee.user?.mentorId || null;
    return {
      ...line,
      daysWorked: Number(line.daysWorked) + Number(line.halfDays || 0) * 0.5,
      fixedSalary: Number(line.fixedSalary),
      leaveDays: Number(line.leaveDays),
      variablePercent: Number(line.variablePercent),
      variableAmount: Number(line.variableAmount),
      bonusAmount: Number(line.bonusAmount),
      additionalPayment: Number(line.additionalPayment),
      tdsPercent: line.tdsPercent === null ? null : Number(line.tdsPercent),
      tdsAmount: Number(line.tdsAmount),
      variablePay: Number(line.variablePay),
      totalPayable: Number(line.totalPayable),
      mentorPayout: mentorId
        ? mentorPayouts.get(`${batch.month}|${mentorId}`) || 0
        : 0,
      employee: {
        ...line.employee,
        tdsPercent:
          line.employee.tdsPercent === null
            ? null
            : Number(line.employee.tdsPercent),
      },
    };
  });
  return {
    ...batch,
    payrollId: displayPayrollId(batch.id, batch.month),
    employeeCount: lines.length,
    totalAmount: lines.reduce((sum, line) => sum + line.totalPayable, 0),
    mentorPayoutTotal: lines.reduce(
      (sum, line) => sum + line.mentorPayout,
      0,
    ),
    lines,
  };
}

async function mentorPayoutsForMonths(months: string[]) {
  const uniqueMonths = [...new Set(months.filter(validMonth))];
  const payouts = new Map<string, number>();
  if (!uniqueMonths.length) return payouts;
  const ranges = uniqueMonths.map((month) => ({ month, ...monthRange(month) }));
  const earliest = new Date(
    Math.min(...ranges.map((range) => range.start.getTime())),
  );
  const latest = new Date(
    Math.max(...ranges.map((range) => range.end.getTime())),
  );
  const lines = await prisma.payrollLineItem.findMany({
    where: {
      batch: {
        status: { in: [...approvedStatuses] },
        startDate: { gte: earliest, lt: latest },
      },
    },
    select: {
      mentorId: true,
      netPayable: true,
      batch: { select: { startDate: true } },
    },
  });
  for (const line of lines) {
    const month = line.batch.startDate.toISOString().slice(0, 7);
    const key = `${month}|${line.mentorId}`;
    payouts.set(key, (payouts.get(key) || 0) + Number(line.netPayable));
  }
  return payouts;
}

const batchInclude = {
  lines: {
    include: {
      employee: { include: { user: { select: { mentorId: true } } } },
    },
    orderBy: { employee: { employeeCode: "asc" as const } },
  },
} as const;

export async function GET(req: NextRequest) {
  const denied = await authorizationErrorAsync(
    req,
    "payroll_processing",
    "view",
  );
  if (denied) return denied;
  const id = req.nextUrl.searchParams.get("id") || undefined;
  const batches = await prisma.employeePayrollBatch.findMany({
    where: id ? { id } : undefined,
    include: batchInclude,
    orderBy: { updatedAt: "desc" },
  });
  const mentorPayouts = await mentorPayoutsForMonths(
    batches.map((batch) => batch.month),
  );
  return NextResponse.json({
    success: true,
    batches: batches.map((batch) => serializeBatch(batch, mentorPayouts)),
  });
}

export async function POST(req: NextRequest) {
  const denied = await authorizationErrorAsync(
    req,
    "payroll_processing",
    "create",
  );
  if (denied) return denied;
  const actor = await getSessionUserAsync(req);
  const { month, lines = {}, persist = false, submit = false } =
    await req.json();
  if (!validMonth(month)) {
    return NextResponse.json(
      { error: "Choose a valid month." },
      { status: 400 },
    );
  }
  if (typeof persist !== "boolean" || typeof submit !== "boolean") {
    return NextResponse.json(
      { error: "persist and submit must be boolean values." },
      { status: 400 },
    );
  }
  if (submit && !persist) {
    return NextResponse.json(
      { error: "Save the payroll before sending it for approval." },
      { status: 400 },
    );
  }

  const existingBatch = await prisma.employeePayrollBatch.findUnique({
    where: { month },
    select: { status: true },
  });
  if (
    existingBatch &&
    ["APPROVED", "LOCKED", "PAID"].includes(existingBatch.status)
  ) {
    return NextResponse.json(
      {
        error:
          "This employee payroll batch is already approved or paid and cannot be recalculated.",
      },
      { status: 409 },
    );
  }

  const { start: periodStart, end: periodEnd } = monthRange(month);
  const [staff, mentorLines] = await Promise.all([
    prisma.employee.findMany({
      where: { status: "ACTIVE" },
      include: {
        monthlyAttendance: { where: { month } },
        user: { select: { mentorId: true } },
      },
    }),
    prisma.payrollLineItem.findMany({
      where: {
        batch: {
          status: { in: [...approvedStatuses] },
          startDate: { gte: periodStart, lt: periodEnd },
        },
      },
      select: { mentorId: true, netPayable: true },
    }),
  ]);
  const mentorPayoutByMentor = new Map<string, number>();
  mentorLines.forEach((line) =>
    mentorPayoutByMentor.set(
      line.mentorId,
      (mentorPayoutByMentor.get(line.mentorId) || 0) + Number(line.netPayable),
    ),
  );

  let create;
  try {
    create = staff.map((employee) => {
      const attendance = employee.monthlyAttendance[0];
      const totalWorkingDays = attendance?.totalWorkingDays || 30;
      const fullDaysWorked = Math.min(
        totalWorkingDays,
        Math.max(0, attendance?.daysWorked || 0),
      );
      const halfDays = Math.max(0, Math.min(
        totalWorkingDays - fullDaysWorked,
        attendance?.halfDays || 0,
      ));
      const daysWorked = fullDaysWorked + halfDays * 0.5;
      const input = (lines[employee.id] || {}) as EmployeePayrollInput;
      const variablePercent = nonNegativeNumber(
        input.variablePercent,
        "Variable percentage",
      );
      if (variablePercent > 999.99) {
        throw new Error("Variable percentage cannot exceed 999.99.");
      }
      const variableAmount = nonNegativeNumber(
        Object.prototype.hasOwnProperty.call(input, "variableAmount")
          ? input.variableAmount
          : employee.variablePay,
        "Variable amount",
      );
      const bonusAmount = nonNegativeNumber(input.bonusAmount, "Bonus amount");
      const fixedSalary = Number(employee.fixedPay);
      const calculation = calculateEmployeePayrollLine({
        fixedSalary,
        variableAmount,
        variablePercent,
        additionalDeduction: 0,
        bonusAmount,
        daysWorked,
        totalWorkingDays,
        tdsEnabled: employee.tdsEnabled,
        tdsPercent: Number(employee.tdsPercent || 0),
      });
      return {
        employeeId: employee.id,
        totalWorkingDays,
        daysWorked: fullDaysWorked,
        leaveDays: totalWorkingDays - daysWorked,
        halfDays,
        fixedSalary,
        variablePercent,
        variableAmount,
        additionalPayment: 0,
        bonusAmount,
        tdsPercent: employee.tdsEnabled
          ? Number(employee.tdsPercent || 0)
          : null,
        tdsAmount: calculation.tdsAmount,
        variablePay: calculation.variablePay,
        totalPayable: calculation.totalPayable,
      };
    });
  } catch (error) {
    return NextResponse.json(
      {
        error:
          error instanceof Error ? error.message : "Invalid payroll values.",
      },
      { status: 400 },
    );
  }

  if (!persist) {
    return NextResponse.json({
      id: `preview-${month}`,
      payrollId: `PREVIEW-${month.replace("-", "")}`,
      month,
      status: "PREVIEW",
      lines: create.map((line, index) => {
        const employee = staff[index];
        return {
          ...line,
          daysWorked: line.daysWorked + line.halfDays * 0.5,
          employee: {
            employeeCode: employee.employeeCode,
            firstName: employee.firstName,
            lastName: employee.lastName,
            tdsEnabled: employee.tdsEnabled,
            tdsPercent:
              employee.tdsPercent === null
                ? null
                : Number(employee.tdsPercent),
          },
          mentorPayout: employee.user?.mentorId
            ? mentorPayoutByMentor.get(employee.user.mentorId) || 0
            : 0,
        };
      }),
    });
  }

  const batch = await prisma.$transaction(async (transaction) => {
    const saved = await transaction.employeePayrollBatch.upsert({
      where: { month },
      update: {
        status: submit ? "SUBMITTED" : "DRAFT",
        submittedAt: submit ? new Date() : null,
        approvedAt: null,
        approvedBy: null,
        lines: { deleteMany: {}, create },
      },
      create: {
        month,
        status: submit ? "SUBMITTED" : "DRAFT",
        submittedAt: submit ? new Date() : null,
        lines: { create },
      },
      include: batchInclude,
    });
    if (actor) {
      await transaction.auditEvent.create({
        data: {
          userId: actor.id,
          action: submit
            ? "EMPLOYEE_PAYROLL_SUBMITTED"
            : "EMPLOYEE_PAYROLL_DRAFT_SAVED",
          entityType: "EmployeePayrollBatch",
          entityId: saved.id,
          details: `${submit ? "Submitted" : "Saved"} employee payroll ${displayPayrollId(saved.id, saved.month)} for ${saved.month} with ${saved.lines.length} employee(s).`,
        },
      });
    }
    return saved;
  });
  const mentorPayouts = new Map(
    [...mentorPayoutByMentor.entries()].map(([mentorId, amount]) => [
      `${month}|${mentorId}`,
      amount,
    ]),
  );
  return NextResponse.json(serializeBatch(batch, mentorPayouts));
}

export async function PATCH(req: NextRequest) {
  const denied = await authorizationErrorAsync(
    req,
    "payroll_processing",
    "approve",
  );
  if (denied) return denied;
  const body = await req.json().catch(() => ({}));
  const id = String(body.id || "").trim();
  const month = String(body.month || "").trim();
  const action = String(body.action || "APPROVE").toUpperCase();
  const note = String(body.note || "").trim();
  if (!id && !validMonth(month)) {
    return NextResponse.json(
      { error: "Payroll ID or a valid month is required." },
      { status: 400 },
    );
  }
  if (!(["APPROVE", "SEND_BACK"] as string[]).includes(action)) {
    return NextResponse.json(
      { error: "Choose a supported payroll review action." },
      { status: 400 },
    );
  }
  if (action === "SEND_BACK" && !note) {
    return NextResponse.json(
      { error: "Add a note explaining the required changes." },
      { status: 400 },
    );
  }

  const actor = await getSessionUserAsync(req);
  const existing = await prisma.employeePayrollBatch.findFirst({
    where: id ? { id } : { month },
  });
  if (!existing) {
    return NextResponse.json(
      { error: "Employee payroll batch not found." },
      { status: 404 },
    );
  }
  if (existing.status !== "SUBMITTED") {
    return NextResponse.json(
      { error: "Only submitted employee payroll can be reviewed." },
      { status: 409 },
    );
  }

  const batch = await prisma.$transaction(async (transaction) => {
    const updated = await transaction.employeePayrollBatch.update({
      where: { id: existing.id },
      data:
        action === "APPROVE"
          ? {
              status: "APPROVED",
              reviewNote: note || null,
              reviewedAt: new Date(),
              reviewedBy: actor?.id || null,
              approvedAt: new Date(),
              approvedBy: actor?.id || null,
            }
          : {
              status: "DRAFT",
              submittedAt: null,
              reviewNote: note,
              reviewedAt: new Date(),
              reviewedBy: actor?.id || null,
              approvedAt: null,
              approvedBy: null,
            },
    });
    if (actor) {
      await transaction.auditEvent.create({
        data: {
          userId: actor.id,
          action:
            action === "APPROVE"
              ? "EMPLOYEE_PAYROLL_APPROVED"
              : "EMPLOYEE_PAYROLL_SENT_BACK",
          entityType: "EmployeePayrollBatch",
          entityId: updated.id,
          details: `${action === "APPROVE" ? "Approved" : "Sent back"} employee payroll ${displayPayrollId(updated.id, updated.month)}${note ? ` with review note: ${note}` : ""}.`,
        },
      });
    }
    return updated;
  });
  return NextResponse.json({ success: true, batch });
}
