import { NextRequest, NextResponse } from "next/server";
import { authorizationErrorAsync, getSessionUserAsync } from "../../../lib/auth/server";
import { prisma } from "../../../lib/db/prisma";
import { ensureServerPersistence } from "../../../lib/db/server-initialization";

function monthRange(month: string) {
  const [year, monthNumber] = month.split("-").map(Number);
  return {
    start: new Date(Date.UTC(year, monthNumber - 1, 1)),
    end: new Date(Date.UTC(year, monthNumber, 1)),
  };
}

function validMonth(month: string) {
  return /^\d{4}-\d{2}$/.test(month);
}

export async function GET(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(req, "employee_records", "view");
  if (denied) return denied;
  const employeeId = String(req.nextUrl.searchParams.get("employeeId") || "").trim();
  const month = String(req.nextUrl.searchParams.get("month") || "").trim();
  if (!employeeId || !validMonth(month)) {
    return NextResponse.json({ success: false, error: "Employee ID and month are required." }, { status: 400 });
  }
  const { start, end } = monthRange(month);
  const attendance = await prisma.employeeAttendance.findMany({
    where: { employeeId, date: { gte: start, lt: end } },
    orderBy: { date: "asc" },
    select: { id: true, date: true, status: true, checkIn: true, checkOut: true, missedReason: true },
  });
  return NextResponse.json({ success: true, attendance });
}

export async function PATCH(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(req, "employee_records", "edit");
  if (denied) return denied;
  const actor = await getSessionUserAsync(req);
  const body = await req.json().catch(() => ({}));
  const employeeId = String(body.employeeId || "").trim();
  const dateValue = String(body.date || "").trim();
  const status = String(body.status || "").toUpperCase();
  if (!employeeId || !/^\d{4}-\d{2}-\d{2}$/.test(dateValue)) {
    return NextResponse.json({ success: false, error: "Employee ID and date are required." }, { status: 400 });
  }
  if (!["PRESENT", "ABSENT", "HALF_DAY", "UNMARKED"].includes(status)) {
    return NextResponse.json({ success: false, error: "Attendance must be Present, Absent, Half day, or Unmarked." }, { status: 400 });
  }
  const date = new Date(`${dateValue}T00:00:00.000Z`);
  const item = await prisma.$transaction(async (transaction) => {
    const updated = status === "UNMARKED"
      ? null
      : await transaction.employeeAttendance.upsert({
          where: { employeeId_date: { employeeId, date } },
          update: { status },
          create: { employeeId, date, status },
        });
    if (status === "UNMARKED") {
      await transaction.employeeAttendance.deleteMany({ where: { employeeId, date } });
    }
    const month = dateValue.slice(0, 7);
    const range = monthRange(month);
    const records = await transaction.employeeAttendance.findMany({
      where: { employeeId, date: { gte: range.start, lt: range.end } },
      select: { status: true },
    });
    const existingMonthly = await transaction.employeeMonthlyAttendance.findUnique({
      where: { employeeId_month: { employeeId, month } },
      select: { totalWorkingDays: true },
    });
    await transaction.employeeMonthlyAttendance.upsert({
      where: { employeeId_month: { employeeId, month } },
      update: {
        daysWorked: records.filter((record) => record.status === "PRESENT").length,
        halfDays: records.filter((record) => record.status === "HALF_DAY").length,
      },
      create: {
        employeeId,
        month,
        totalWorkingDays: existingMonthly?.totalWorkingDays || new Date(range.end.getTime() - 1).getUTCDate(),
        daysWorked: records.filter((record) => record.status === "PRESENT").length,
        halfDays: records.filter((record) => record.status === "HALF_DAY").length,
      },
    });
    if (actor) {
      await transaction.auditEvent.create({
        data: {
          userId: actor.id,
          action: "EMPLOYEE_ATTENDANCE_UPDATED",
          entityType: "EmployeeAttendance",
          entityId: updated?.id || `${employeeId}:${dateValue}`,
          details: `Updated employee attendance for ${dateValue} to ${status}.`,
        },
      });
    }
    return updated;
  });
  return NextResponse.json({ success: true, attendance: item });
}
