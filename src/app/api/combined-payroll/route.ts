import { NextRequest, NextResponse } from "next/server";
import { authorizationErrorAsync, getSessionUserAsync } from "../../../lib/auth/server";
import { prisma } from "../../../lib/db/prisma";
import { ensureServerPersistence } from "../../../lib/db/server-initialization";
import { generateBatchFromPostgres } from "../../../lib/payroll/server-engine";
import { calculateEmployeePayrollLine } from "../../../lib/payroll/employee-calculation";

function validMonth(month: string) {
  return /^\d{4}-\d{2}$/.test(month);
}

function monthDates(month: string) {
  const [year, number] = month.split("-").map(Number);
  const start = new Date(Date.UTC(year, number - 1, 1));
  const end = new Date(Date.UTC(year, number, 0, 23, 59, 59, 999));
  return { start, end };
}

function money(value: unknown) {
  return Number(Number(value || 0).toFixed(2));
}

function displayId(id: string, month: string) {
  return `COMB-${month.replace("-", "")}-${id.slice(0, 6).toUpperCase()}`;
}

type EmployeeOverride = {
  variablePercent?: number;
  variableAmount?: number;
  bonusAmount?: number;
};

type MentorOverrides = {
  excludedClassIds?: string[];
  classPayrollPlanOverrides?: Record<string, string>;
  sessionPayrollOverrides?: Record<string, { payrollPlanId?: string; unitRate?: number; payoutFactor?: number }>;
};

async function calculate(
  month: string,
  options?: {
    employeeOverrides?: Record<string, EmployeeOverride>;
    mentorOverrides?: MentorOverrides;
  },
) {
  const { start, end } = monthDates(month);
  const [employees, employeeBatch, mentorBatch] = await Promise.all([
    prisma.employee.findMany({
      where: { status: "ACTIVE" },
      include: {
        monthlyAttendance: { where: { month } },
        user: { select: { mentorId: true } },
      },
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
    }),
    prisma.employeePayrollBatch.findUnique({
      where: { month },
      include: { lines: true },
    }),
    generateBatchFromPostgres({
      periodId: month,
      startDate: start.toISOString(),
      endDate: end.toISOString(),
      excludedClassIds: options?.mentorOverrides?.excludedClassIds,
      classPayrollPlanOverrides: options?.mentorOverrides?.classPayrollPlanOverrides,
      sessionPayrollOverrides: options?.mentorOverrides?.sessionPayrollOverrides,
    }, { persist: false }),
  ]);

  const employeeLineById = new Map((employeeBatch?.lines || []).map((line) => [line.employeeId, line]));
  const mentorTotals = new Map<string, { teaching: number; bonus: number; penalties: number; gross: number; net: number; classes: number }>();
  for (const line of mentorBatch.lineItems) {
    const current = mentorTotals.get(line.mentorId) || { teaching: 0, bonus: 0, penalties: 0, gross: 0, net: 0, classes: 0 };
    current.teaching += Number(line.baseSalaryAmount) + Number(line.classEarnings) + Number(line.durationEarnings) + Number(line.studentEarnings) + Number(line.revenueShareEarnings);
    current.bonus += Number(line.bonusAmount);
    current.penalties += Number(line.penaltyDeductions);
    current.gross += Number(line.grossEarnings);
    current.net += Number(line.netPayable);
    current.classes += Number(line.eligibleClassesCount);
    mentorTotals.set(line.mentorId, current);
  }

  const mentors = await prisma.mentor.findMany({
    where: { id: { in: [...mentorTotals.keys()] } },
    select: { id: true, firstName: true, lastName: true, email: true },
  });
  const mentorById = new Map(mentors.map((mentor) => [mentor.id, mentor]));
  const linkedMentorIds = new Set(employees.map((employee) => employee.user?.mentorId).filter((id): id is string => Boolean(id)));
  const lines: Array<Record<string, unknown>> = [];

  for (const employee of employees) {
    const attendance = employee.monthlyAttendance[0];
    const totalWorkingDays = attendance?.totalWorkingDays || new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
    const fullDays = Math.min(totalWorkingDays, Math.max(0, attendance?.daysWorked || 0));
    const halfDays = Math.max(0, Math.min(totalWorkingDays - fullDays, attendance?.halfDays || 0));
    const effectiveDays = fullDays + halfDays * 0.5;
    const leaveDays = Math.max(0, totalWorkingDays - effectiveDays);
    const priorLine = employeeLineById.get(employee.id);
    const override = options?.employeeOverrides?.[employee.id];
    const variablePercent =
      override?.variablePercent !== undefined
        ? Math.min(999.99, Math.max(0, Number(override.variablePercent)))
        : Number(priorLine?.variablePercent || 0);
    const variableAmount =
      override?.variableAmount !== undefined
        ? Math.max(0, Number(override.variableAmount))
        : Number(employee.variablePay);
    const bonus =
      override?.bonusAmount !== undefined
        ? Math.max(0, Number(override.bonusAmount))
        : Number(priorLine?.bonusAmount || 0);
    const salary = calculateEmployeePayrollLine({
      fixedSalary: Number(employee.fixedPay),
      variableAmount,
      variablePercent,
      additionalDeduction: 0,
      bonusAmount: bonus,
      daysWorked: effectiveDays,
      totalWorkingDays,
      tdsEnabled: false,
      tdsPercent: 0,
    });
    const mentorId = employee.user?.mentorId || undefined;
    const mentor = mentorId ? mentorTotals.get(mentorId) : undefined;
    const employeeSalary = salary.proratedFixedSalary + salary.variablePay;
    const mentorBonus = mentor?.bonus || 0;
    const penaltyAmount = mentor?.penalties || 0;
    const grossPayable = employeeSalary + bonus + (mentor?.teaching || 0) + mentorBonus - penaltyAmount;
    const tdsAmount = employee.tdsEnabled ? Math.round(Math.max(0, grossPayable) * Number(employee.tdsPercent || 0) / 100) : 0;
    lines.push({
      personKey: employee.id,
      employeeId: employee.id,
      mentorId: mentorId || null,
      personName: `${employee.firstName} ${employee.lastName}`.trim(),
      employeeCode: employee.employeeCode,
      mentorCode: mentorId || null,
      employeeSalary: money(employeeSalary),
      mentorTeachingPayout: money(mentor?.teaching || 0),
      bonusAmount: money(bonus + mentorBonus),
      penaltyAmount: money(penaltyAmount),
      tdsAmount: money(tdsAmount),
      grossPayable: money(grossPayable),
      netPayable: money(grossPayable - tdsAmount),
      calculationDetails: {
        fixedSalary: Number(employee.fixedPay),
        proratedFixedSalary: salary.proratedFixedSalary,
        variablePay: salary.variablePay,
        employeeSalary,
        variablePercent,
        variableAmount,
        baseVariableAmount: Number(employee.variablePay),
        daysWorked: effectiveDays,
        totalWorkingDays,
        halfDays,
        leaveDays,
        employeeBonus: bonus,
        mentorBonus,
        mentorClasses: mentor?.classes || 0,
        linkedMentor: Boolean(mentorId),
        tdsEnabled: employee.tdsEnabled,
        tdsPercent: Number(employee.tdsPercent || 0),
      },
    });
  }

  for (const [mentorId, totals] of mentorTotals) {
    if (linkedMentorIds.has(mentorId)) continue;
    const mentor = mentorById.get(mentorId);
    if (!mentor) continue;
    lines.push({
      personKey: mentor.id,
      employeeId: null,
      mentorId: mentor.id,
      personName: `${mentor.firstName} ${mentor.lastName}`.trim(),
      employeeCode: null,
      mentorCode: mentor.id,
      employeeSalary: 0,
      mentorTeachingPayout: money(totals.teaching),
      bonusAmount: money(totals.bonus),
      penaltyAmount: money(totals.penalties),
      tdsAmount: 0,
      grossPayable: money(totals.gross),
      netPayable: money(totals.net),
      calculationDetails: { mentorClasses: totals.classes, linkedMentor: false, source: "MENTOR_PAYROLL_ENGINE" },
    });
  }
  lines.sort((a, b) => String(a.personName).localeCompare(String(b.personName), undefined, { sensitivity: "base" }));
  return { month, lines, mentorWarnings: mentorBatch.warnings };
}

function serialize(batch: any) {
  return {
    id: batch.id,
    payrollId: displayId(batch.id, batch.month),
    month: batch.month,
    status: batch.status,
    submittedAt: batch.submittedAt,
    approvedAt: batch.approvedAt,
    reviewNote: batch.reviewNote,
    lines: batch.lines.map((line: any) => {
      const details = line.calculationDetails && typeof line.calculationDetails === "object" && !Array.isArray(line.calculationDetails) ? line.calculationDetails : {};
      const employee = line.employee;
      const mentor = line.mentor;
      const safeLine = { ...line };
      delete safeLine.employee;
      delete safeLine.mentor;
      delete safeLine.batch;
      return {
      ...safeLine,
      ...details,
      personName: details.personName || (employee ? `${employee.firstName} ${employee.lastName}`.trim() : mentor ? `${mentor.firstName} ${mentor.lastName}`.trim() : line.personKey),
      employeeCode: details.employeeCode ?? employee?.employeeCode ?? null,
      mentorCode: details.mentorCode ?? line.mentorId ?? null,
      reviewStatus: details.reviewStatus || (batch.status === "APPROVED" ? "APPROVED" : "PENDING"),
      reviewNote: details.reviewNote || null,
      employeeSalary: money(line.employeeSalary),
      mentorTeachingPayout: money(line.mentorTeachingPayout),
      bonusAmount: money(line.bonusAmount),
      penaltyAmount: money(line.penaltyAmount),
      tdsAmount: money(line.tdsAmount),
      grossPayable: money(line.grossPayable),
      netPayable: money(line.netPayable),
      };
    }),
  };
}

export async function GET(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(req, "payroll_processing", "view");
  if (denied) return denied;
  const batches = await prisma.unifiedPayrollBatch.findMany({ orderBy: { updatedAt: "desc" }, include: { lines: { include: { employee: true, mentor: true } } } });
  return NextResponse.json({ success: true, batches: batches.map(serialize) });
}

export async function POST(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(req, "payroll_processing", "create");
  if (denied) return denied;
  const actor = await getSessionUserAsync(req);
  const body = await req.json().catch(() => ({}));
  const month = String(body.month || "").trim();
  const action = String(body.action || "CALCULATE").toUpperCase();
  if (!validMonth(month) || !["CALCULATE", "SAVE", "SUBMIT"].includes(action)) return NextResponse.json({ error: "Choose a valid month and payroll action." }, { status: 400 });
  const existing = await prisma.unifiedPayrollBatch.findUnique({ where: { month }, select: { id: true, status: true } });
  if (existing && ["APPROVED", "LOCKED", "PAID"].includes(existing.status)) return NextResponse.json({ error: "This combined payroll is already approved or paid." }, { status: 409 });
  const calculated = await calculate(month, {
    employeeOverrides: body.employeeOverrides && typeof body.employeeOverrides === "object" ? body.employeeOverrides : undefined,
    mentorOverrides: body.mentorOverrides && typeof body.mentorOverrides === "object" ? body.mentorOverrides : undefined,
  });
  if (action === "CALCULATE") return NextResponse.json({ success: true, isPreview: true, ...calculated });
  const persistLines = calculated.lines.map((line: any) => ({
    personKey: line.personKey,
    employeeId: line.employeeId,
    mentorId: line.mentorId,
    employeeSalary: line.employeeSalary,
    mentorTeachingPayout: line.mentorTeachingPayout,
    bonusAmount: line.bonusAmount,
    penaltyAmount: line.penaltyAmount,
    tdsAmount: line.tdsAmount,
    grossPayable: line.grossPayable,
    netPayable: line.netPayable,
    calculationDetails: { ...(line.calculationDetails || {}), personName: line.personName, employeeCode: line.employeeCode, mentorCode: line.mentorCode },
  }));
  const saved = await prisma.$transaction(async (transaction) => {
    const batch = await transaction.unifiedPayrollBatch.upsert({
      where: { month },
      update: { status: action === "SUBMIT" ? "SUBMITTED" : "DRAFT", submittedAt: action === "SUBMIT" ? new Date() : null, approvedAt: null, approvedBy: null, lines: { deleteMany: {}, create: persistLines as any } },
      create: { month, status: action === "SUBMIT" ? "SUBMITTED" : "DRAFT", submittedAt: action === "SUBMIT" ? new Date() : null, lines: { create: persistLines as any } },
      include: { lines: true },
    });
    if (actor) await transaction.auditEvent.create({ data: { userId: actor.id, action: action === "SUBMIT" ? "UNIFIED_PAYROLL_SUBMITTED" : "UNIFIED_PAYROLL_DRAFT_SAVED", entityType: "UnifiedPayrollBatch", entityId: batch.id, details: `${action === "SUBMIT" ? "Submitted" : "Saved"} combined payroll for ${month}.` } });
    return batch;
  });
  return NextResponse.json({ success: true, ...serialize(saved) });
}

export async function PATCH(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(req, "payroll_processing", "approve");
  if (denied) return denied;
  const actor = await getSessionUserAsync(req);
  const body = await req.json().catch(() => ({}));
  const id = String(body.id || "").trim();
  const action = String(body.action || "").toUpperCase();
  const lineId = String(body.lineId || "").trim();
  if (!id || !["APPROVE", "SEND_BACK", "APPROVE_LINE", "SEND_BACK_LINE", "APPROVE_ALL", "SEND_BACK_ALL"].includes(action)) return NextResponse.json({ error: "A payroll ID and review action are required." }, { status: 400 });
  const batch = await prisma.unifiedPayrollBatch.findUnique({ where: { id }, include: { lines: true } });
  if (!batch || batch.status !== "SUBMITTED") return NextResponse.json({ error: "Only submitted combined payroll can be reviewed." }, { status: 409 });
  const note = String(body.note || "").trim();
  const lineAction = action === "APPROVE_LINE" || action === "SEND_BACK_LINE";
  if (lineAction && !lineId) return NextResponse.json({ error: "A payroll line is required for this review action." }, { status: 400 });
  if (lineAction) {
    const line = batch.lines.find((item) => item.id === lineId);
    if (!line) return NextResponse.json({ error: "Payroll line not found." }, { status: 404 });
    const details = (line.calculationDetails && typeof line.calculationDetails === "object" && !Array.isArray(line.calculationDetails)) ? line.calculationDetails as Record<string, unknown> : {};
    const updatedLine = await prisma.unifiedPayrollLine.update({ where: { id: line.id }, data: { calculationDetails: { ...details, reviewStatus: action === "APPROVE_LINE" ? "APPROVED" : "CHANGES_REQUESTED", reviewNote: note || (action === "SEND_BACK_LINE" ? "Changes requested" : null) } } });
    const updated = await prisma.unifiedPayrollBatch.findUniqueOrThrow({ where: { id }, include: { lines: { include: { employee: true, mentor: true } } } });
    return NextResponse.json({ success: true, ...serialize(updated), updatedLineId: updatedLine.id });
  }
  const allDetails = (line: any, reviewStatus: string) => {
    const details = (line.calculationDetails && typeof line.calculationDetails === "object" && !Array.isArray(line.calculationDetails)) ? line.calculationDetails as Record<string, unknown> : {};
    return { ...details, reviewStatus, reviewNote: note || (reviewStatus === "CHANGES_REQUESTED" ? "Changes requested" : null) };
  };
  const isApproveAll = action === "APPROVE" || action === "APPROVE_ALL";
  const updated = await prisma.$transaction(async (transaction) => {
    await Promise.all(batch.lines.map((line) => transaction.unifiedPayrollLine.update({ where: { id: line.id }, data: { calculationDetails: allDetails(line, isApproveAll ? "APPROVED" : "CHANGES_REQUESTED") } })));
    return transaction.unifiedPayrollBatch.update({ where: { id }, data: isApproveAll ? { status: "APPROVED", approvedAt: new Date(), approvedBy: actor?.id || null, reviewNote: note || null } : { status: "DRAFT", submittedAt: null, reviewNote: note || "Changes requested" }, include: { lines: { include: { employee: true, mentor: true } } } });
  });
  return NextResponse.json({ success: true, ...serialize(updated) });
}

export async function DELETE(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(req, "payroll_processing", "delete");
  if (denied) return denied;
  const id = String(req.nextUrl.searchParams.get("id") || "").trim();
  const batch = await prisma.unifiedPayrollBatch.findUnique({ where: { id }, select: { status: true } });
  if (!batch || batch.status !== "DRAFT") return NextResponse.json({ error: "Only draft combined payroll can be deleted." }, { status: 409 });
  await prisma.unifiedPayrollBatch.delete({ where: { id } });
  return NextResponse.json({ success: true });
}
