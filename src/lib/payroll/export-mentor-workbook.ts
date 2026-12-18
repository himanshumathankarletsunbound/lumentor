import { ClassEvent } from '../types/models';
import { InitiativeEntry, PayrollPlan, Penalty } from '../types/payroll';
import { formatDateTime } from '../utils/formatters';

export type ExportSessionOverride = {
  payrollPlanId?: string;
  unitRate: number;
  payoutFactor: number;
};

function roundMoney(value: number): number {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function hasBillableAbsence(classEvent: ClassEvent): boolean {
  return classEvent.students.some((student) => student.attendanceStatus === 'ABSENT_BILLABLE');
}

function hasOnlyAbsentAttendance(classEvent: ClassEvent): boolean {
  if (classEvent.students.length > 0) {
    return (
      !classEvent.students.some(
        (student) => student.attendanceStatus === 'PRESENT' || student.attendanceStatus === 'LATE',
      ) &&
      !hasBillableAbsence(classEvent) &&
      classEvent.students.some((student) => student.attendanceStatus === 'ABSENT')
    );
  }
  return classEvent.attendanceStatusSummary === 'ALL_ABSENT';
}

function attendanceSummaryForExport(classEvent: ClassEvent): string {
  const counts = [
    ['Present', classEvent.students.filter((s) => s.attendanceStatus === 'PRESENT' || s.attendanceStatus === 'LATE').length],
    ['Absent', classEvent.students.filter((s) => s.attendanceStatus === 'ABSENT').length],
    ['Absent billable', classEvent.students.filter((s) => s.attendanceStatus === 'ABSENT_BILLABLE').length],
    ['Unmarked', classEvent.students.filter((s) => s.attendanceStatus === 'UNMARKED').length],
  ].filter(([, count]) => Number(count) > 0);
  if (counts.length) {
    return counts.map(([label, count]) => `${label} (${count})`).join(', ');
  }
  return classEvent.attendanceStatusSummary.replaceAll('_', ' ');
}

export async function exportMentorPayrollWorkbook(params: {
  fileName: string;
  mentorName: string;
  mentorId: string;
  batchLabel: string;
  batchStatus: string;
  month: string;
  startDate: string;
  endDate: string;
  classes: ClassEvent[];
  plans: PayrollPlan[];
  incentives: InitiativeEntry[];
  penalties: Penalty[];
  excludedClassIds?: string[];
  classPayrollPlanOverrides?: Record<string, string>;
  sessionPayrollOverrides?: Record<string, ExportSessionOverride>;
  classPayoutOverride?: number;
  totalNetOverride?: number;
  extraSummaryRows?: Array<{ Item: string; Amount: string | number; Notes: string }>;
}) {
  const {
    fileName,
    mentorName,
    mentorId,
    batchLabel,
    batchStatus,
    month,
    startDate,
    endDate,
    classes,
    plans,
    incentives,
    penalties,
    excludedClassIds = [],
    classPayrollPlanOverrides = {},
    sessionPayrollOverrides = {},
    classPayoutOverride,
    totalNetOverride,
    extraSummaryRows = [],
  } = params;

  const XLSX = await import('xlsx');
  const plansById = new Map(plans.map((plan) => [plan.id, plan]));
  const uniqueClasses = Array.from(new Map(classes.map((item) => [item.id, item])).values());

  const planRollup = new Map<
    string,
    {
      planName: string;
      model: string;
      sessions: number;
      minutes: number;
      baseSalary: number;
      classEarnings: number;
      durationEarnings: number;
      studentEarnings: number;
      revenueEarnings: number;
    }
  >();

  let computedClassPayout = 0;

  const sessionRows = uniqueClasses.map((classEvent) => {
    const isExcluded = excludedClassIds.includes(classEvent.id);
    const hasBillable = hasBillableAbsence(classEvent);
    const hasPresent =
      classEvent.students.some(
        (student) => student.attendanceStatus === 'PRESENT' || student.attendanceStatus === 'LATE',
      ) || classEvent.attendanceStatusSummary === 'ALL_PRESENT';
    const sessionOverride = sessionPayrollOverrides[classEvent.id];
    const planId =
      sessionOverride?.payrollPlanId ||
      (hasBillable
        ? classPayrollPlanOverrides[classEvent.id] || classEvent.mappedPayrollPlanId
        : hasPresent
          ? classEvent.mappedPayrollPlanId
          : undefined);
    const plan = planId ? plansById.get(planId) : undefined;
    const statusIsPayable = Boolean(plan?.payableClassStatuses.includes(classEvent.status));
    const isPayable = Boolean(plan && statusIsPayable && !isExcluded);
    const lateFactor = classEvent.isLateCancellation
      ? (plan?.lateCancellationPayPercent || 0) / 100
      : 1;
    const groupFactor = classEvent.isGroup ? plan?.groupMultiplier || 1 : 1;
    const paidStudents = classEvent.students.filter((student) =>
      ['PRESENT', 'LATE', 'ABSENT_BILLABLE'].includes(student.attendanceStatus),
    ).length;
    const baseRate = plan
      ? Number(
          plan.subjectRates?.[classEvent.subjectId] ??
            plan.branchRates?.[classEvent.branchId] ??
            plan.defaultClassRate,
        )
      : 0;
    const overriddenRate = sessionOverride?.unitRate;
    const overriddenFactor = sessionOverride?.payoutFactor;
    let unitRate = 0;
    let payoutFactor = 0;
    let quantity = 0;
    let sessionPayout = 0;
    let calculation = 'Not payable';

    if (isPayable && plan) {
      if (plan.compensationModel === 'PER_CLASS') {
        unitRate = overriddenRate ?? baseRate;
        payoutFactor = overriddenFactor ?? groupFactor * lateFactor;
        quantity = 1;
        sessionPayout = unitRate * payoutFactor;
        calculation = '1 session × rate × factor';
      } else if (plan.compensationModel === 'DURATION_BASED') {
        unitRate = overriddenRate ?? Number(plan.hourlyRate);
        payoutFactor = overriddenFactor ?? lateFactor;
        quantity = 1;
        sessionPayout = quantity * unitRate * payoutFactor;
        calculation = '1 session × plan rate × factor';
      } else if (plan.compensationModel === 'PER_STUDENT') {
        unitRate = overriddenRate ?? Number(plan.perStudentRate);
        payoutFactor = overriddenFactor ?? lateFactor;
        quantity = paidStudents;
        sessionPayout = quantity * unitRate * payoutFactor;
        calculation = 'paid students × rate × factor';
      } else if (plan.compensationModel === 'PERCENTAGE_BASED') {
        unitRate = overriddenRate ?? Number(plan.sessionRevenueBasis || 0);
        payoutFactor = overriddenFactor ?? (Number(plan.revenuePercentage) / 100) * lateFactor;
        quantity = 1;
        sessionPayout = unitRate * payoutFactor;
        calculation = 'revenue basis × percentage × factor';
      } else if (plan.compensationModel === 'HYBRID') {
        const hybridFactor = overriddenFactor ?? groupFactor * lateFactor;
        const hybridRate = overriddenRate ?? baseRate;
        const classAmount = hybridRate * hybridFactor;
        const durationAmount = (overriddenRate ?? Number(plan.hourlyRate)) * hybridFactor;
        const studentAmount =
          paidStudents * (overriddenRate ?? Number(plan.perStudentRate)) * hybridFactor;
        unitRate = hybridRate;
        payoutFactor = hybridFactor;
        quantity = 1;
        sessionPayout = classAmount + durationAmount + studentAmount;
        calculation = 'class + duration + student components';
      } else {
        calculation = 'Fixed salary is shown in payout summary, not per session';
      }

      computedClassPayout += sessionPayout;
      const existing = planRollup.get(plan.id) || {
        planName: plan.name,
        model: plan.compensationModel,
        sessions: 0,
        minutes: 0,
        baseSalary: Number(plan.baseSalary || 0),
        classEarnings: 0,
        durationEarnings: 0,
        studentEarnings: 0,
        revenueEarnings: 0,
      };
      existing.sessions += 1;
      existing.minutes += classEvent.durationMinutes;
      if (plan.compensationModel === 'PER_CLASS') existing.classEarnings += sessionPayout;
      else if (plan.compensationModel === 'DURATION_BASED') existing.durationEarnings += sessionPayout;
      else if (plan.compensationModel === 'PER_STUDENT') existing.studentEarnings += sessionPayout;
      else if (plan.compensationModel === 'PERCENTAGE_BASED') existing.revenueEarnings += sessionPayout;
      else if (plan.compensationModel === 'HYBRID') existing.classEarnings += sessionPayout;
      planRollup.set(plan.id, existing);
    } else if (isExcluded) {
      calculation = 'Removed from this payout';
    } else if (!plan) {
      calculation = hasBillable
        ? 'Billable plan not selected'
        : hasPresent
          ? 'Title Mapper plan not assigned'
          : 'Attendance is not payable';
    } else if (!statusIsPayable) {
      calculation = `Class status ${classEvent.status} is not payable in this plan`;
    }

    return {
      'Session ID': classEvent.externalId || classEvent.id,
      'Classcard Class ID': classEvent.classcardClassId || '',
      'Class title': classEvent.title,
      Subject: classEvent.subjectName,
      'Start date & time': formatDateTime(classEvent.startTime),
      'End date & time': formatDateTime(classEvent.endTime),
      'Duration (minutes)': classEvent.durationMinutes,
      'Session quantity': quantity,
      Attendance: attendanceSummaryForExport(classEvent),
      'Class status': classEvent.status,
      'Payroll plan': plan?.name || '',
      'Plan code': plan?.code || '',
      'Compensation model': plan?.compensationModel || '',
      'Unit rate': roundMoney(unitRate),
      'Payout factor': roundMoney(payoutFactor),
      'Calculated session payout': roundMoney(sessionPayout),
      'Payout status': isExcluded ? 'EXCLUDED' : isPayable ? 'PAYABLE' : 'NOT PAYABLE',
      Calculation: sessionOverride ? `Manual override · ${calculation}` : calculation,
    };
  });

  const approvedPenalties = penalties.filter(
    (item) => item.status === 'APPROVED' || item.status === 'APPLIED',
  );
  const adjustmentRows = [
    ...incentives.map((item) => ({
      Type: 'Incentive / fixed payout',
      Name: item.name,
      'Plan / category': item.planName || 'Custom',
      Quantity: item.count,
      'Unit amount': roundMoney(item.amount),
      Factor: roundMoney(item.payoutFactor),
      Amount: roundMoney(item.totalAmount),
      Status: 'Included',
    })),
    ...approvedPenalties.map((item) => ({
      Type: 'Penalty',
      Name: item.reason,
      'Plan / category': item.category,
      Quantity: 1,
      'Unit amount': roundMoney(item.amount),
      Factor: 1,
      Amount: -roundMoney(item.amount),
      Status: item.status === 'APPLIED' ? 'Applied' : 'Approved and included',
    })),
  ];

  const payoutRows = Array.from(planRollup.values()).map((item) => ({
    'Payroll plan': item.planName,
    'Compensation model': item.model,
    'Payable sessions': item.sessions,
    'Eligible minutes': item.minutes,
    'Fixed/base salary': roundMoney(item.baseSalary),
    'Per-class earnings': roundMoney(item.classEarnings),
    'Duration earnings': roundMoney(item.durationEarnings),
    'Per-student earnings': roundMoney(item.studentEarnings),
    'Revenue-share earnings': roundMoney(item.revenueEarnings),
    'Plan subtotal': roundMoney(
      item.baseSalary +
        item.classEarnings +
        item.durationEarnings +
        item.studentEarnings +
        item.revenueEarnings,
    ),
  }));

  const classPayout = classPayoutOverride ?? computedClassPayout;
  const incentivesTotal = incentives.reduce((sum, item) => sum + Number(item.totalAmount || 0), 0);
  const penaltiesTotal = approvedPenalties.reduce((sum, item) => sum + Number(item.amount || 0), 0);
  const totalNet = totalNetOverride ?? classPayout + incentivesTotal - penaltiesTotal;

  const summaryRows = [
    { Item: 'Mentor', Amount: mentorName, Notes: mentorId },
    { Item: 'Payout', Amount: batchLabel, Notes: batchStatus },
    {
      Item: 'Period',
      Amount: month,
      Notes: `${formatDateTime(startDate).split(' at ')[0]} – ${formatDateTime(endDate).split(' at ')[0]}`,
    },
    {
      Item: 'Unique sessions',
      Amount: uniqueClasses.length,
      Notes: 'Each class event appears once, regardless of student roster size.',
    },
    {
      Item: 'Present sessions',
      Amount: uniqueClasses.filter((item) =>
        item.students.some(
          (student) => student.attendanceStatus === 'PRESENT' || student.attendanceStatus === 'LATE',
        ),
      ).length,
      Notes: '',
    },
    {
      Item: 'Absent sessions',
      Amount: uniqueClasses.filter(hasOnlyAbsentAttendance).length,
      Notes: 'Non-billable absences',
    },
    {
      Item: 'Absent billable sessions',
      Amount: uniqueClasses.filter(hasBillableAbsence).length,
      Notes: '',
    },
    {
      Item: 'Unmarked sessions',
      Amount: uniqueClasses.filter((item) => item.attendanceStatusSummary === 'UNMARKED').length,
      Notes: '',
    },
    { Item: 'Class payout', Amount: roundMoney(classPayout), Notes: 'Session earnings only' },
    { Item: 'Incentives / fixed payouts', Amount: roundMoney(incentivesTotal), Notes: '' },
    { Item: 'Approved penalties', Amount: -roundMoney(penaltiesTotal), Notes: '' },
    ...extraSummaryRows,
    { Item: 'Total payout', Amount: roundMoney(totalNet), Notes: 'Net payable in this payout' },
  ];

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(summaryRows), 'Payout summary');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sessionRows), 'Unique sessions');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(payoutRows), 'Plan totals');
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(adjustmentRows), 'Adjustments');
  XLSX.writeFile(workbook, fileName);
}
