'use client';

import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppShell } from '../../../components/layout/AppShell';
import { Button } from '../../../components/ui/Button';
import { Alert } from '../../../components/ui/Alert';
import { Badge } from '../../../components/ui/Badge';
import { Card, CardContent, CardHeader } from '../../../components/ui/Card';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '../../../components/ui/Table';
import { Tabs } from '../../../components/ui/Tabs';
import { Modal } from '../../../components/ui/Modal';
import { SearchableSelect } from '../../../components/ui/SearchableSelect';
import { formatCurrency, formatDateTime } from '../../../lib/utils/formatters';
import { ClassEvent, Mentor, Branch, Subject } from '../../../lib/types/models';
import { InitiativeEntry, InitiativePlan, Penalty, PenaltyPolicy, PayrollBatch, PayrollPlan } from '../../../lib/types/payroll';
import { Download, Pencil, Plus, RefreshCw, RotateCcw, Trash2 } from 'lucide-react';

type SessionPayrollOverride = {
  payrollPlanId: string;
  unitRate: number;
  payoutFactor: number;
};

function monthBounds(month: string) {
  const [year, monthNumber] = month.split('-').map(Number);
  return {
    startDate: new Date(Date.UTC(year, monthNumber - 1, 1)).toISOString(),
    endDate: new Date(Date.UTC(year, monthNumber, 0, 23, 59, 59, 999)).toISOString(),
  };
}

function attendanceBadges(classEvent: ClassEvent) {
  const counts = new Map<string, number>();
  for (const student of classEvent.students) {
    const label = student.attendanceStatus === 'ABSENT_BILLABLE'
      ? 'Absent billable'
      : student.attendanceStatus === 'EXCUSED'
        ? 'Cancel'
      : student.attendanceStatus === 'UNMARKED'
        ? 'Unmarked'
        : student.attendanceStatus === 'LATE'
          ? 'Present'
          : student.attendanceStatus.charAt(0) + student.attendanceStatus.slice(1).toLowerCase();
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  if (counts.size === 0) counts.set('Unmarked', 1);
  return Array.from(counts.entries()).map(([label, count]) => ({ label, count }));
}

function hasBillableAbsence(classEvent: ClassEvent) {
  return classEvent.students.some((student) => student.attendanceStatus === 'ABSENT_BILLABLE');
}

function hasOnlyAbsentAttendance(classEvent: ClassEvent) {
  return classEvent.students.length > 0
    && classEvent.students.every(
      (student) => student.attendanceStatus === 'ABSENT' || student.attendanceStatus === 'EXCUSED',
    );
}

function attendanceSummaryForExport(classEvent: ClassEvent) {
  const counts = new Map<string, number>();
  for (const student of classEvent.students) {
    const label = student.attendanceStatus === 'ABSENT_BILLABLE'
      ? 'Absent billable'
      : student.attendanceStatus === 'EXCUSED'
        ? 'Cancel'
      : student.attendanceStatus === 'UNMARKED'
        ? 'Unmarked'
        : student.attendanceStatus === 'LATE'
          ? 'Present'
          : student.attendanceStatus.charAt(0) + student.attendanceStatus.slice(1).toLowerCase();
    counts.set(label, (counts.get(label) || 0) + 1);
  }
  return counts.size ? Array.from(counts.entries()).map(([label, count]) => `${label} (${count})`).join(', ') : 'Unmarked (0)';
}

function roundMoney(value: number) {
  return Math.round(value * 100) / 100;
}

function planUnitRate(plan?: PayrollPlan) {
  if (!plan) return 0;
  if (plan.compensationModel === 'DURATION_BASED') return Number(plan.hourlyRate);
  if (plan.compensationModel === 'PER_STUDENT') return Number(plan.perStudentRate);
  if (plan.compensationModel === 'PERCENTAGE_BASED') return Number(plan.sessionRevenueBasis || 0);
  return Number(plan.defaultClassRate);
}

function batchStatusVariant(status: PayrollBatch['status']): 'warning' | 'info' | 'success' | 'neutral' {
  if (status === 'DRAFT') return 'warning';
  if (status === 'SUBMITTED') return 'info';
  if (status === 'APPROVED') return 'success';
  return 'neutral';
}

export default function SinglePayoutPage() {
  const [tab, setTab] = useState<'payout' | 'drafts' | 'history'>('payout');
  const [month, setMonth] = useState('2000-01');
  const [mentorId, setMentorId] = useState('');
  const [mentors, setMentors] = useState<Mentor[]>([]);
  const [mentorSearch, setMentorSearch] = useState('');
  const [mentorMenuOpen, setMentorMenuOpen] = useState(false);
  const mentorsInitialized = useRef(false);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [subjects, setSubjects] = useState<Subject[]>([]);
  const [classes, setClasses] = useState<ClassEvent[]>([]);
  const [batch, setBatch] = useState<PayrollBatch | null>(null);
  const [isPreview, setIsPreview] = useState(false);
  const [plans, setPlans] = useState<PayrollPlan[]>([]);
  const [classPayrollPlanOverrides, setClassPayrollPlanOverrides] = useState<Record<string, string>>({});
  const [sessionPayrollOverrides, setSessionPayrollOverrides] = useState<Record<string, SessionPayrollOverride>>({});
  const [editingClass, setEditingClass] = useState<ClassEvent | null>(null);
  const [sessionOverrideForm, setSessionOverrideForm] = useState({ payrollPlanId: '', unitRate: '', payoutFactor: '1' });
  const [excludedClassIds, setExcludedClassIds] = useState<string[]>([]);
  const [notice, setNotice] = useState<{ type: 'success' | 'error'; message: string } | null>(null);
  const [addingClass, setAddingClass] = useState(false);
  const [classForm, setClassForm] = useState({ title: '', subjectId: '', branchId: '', startTime: `${month}-01T10:00`, durationMinutes: '60' });
  const [incentiveOpen, setIncentiveOpen] = useState(false);
  const [incentivePlanId, setIncentivePlanId] = useState('');
  const [incentiveReason, setIncentiveReason] = useState('');
  const [incentiveAmount, setIncentiveAmount] = useState('');
  const [initiativePlans, setInitiativePlans] = useState<InitiativePlan[]>([]);
  const [incentives, setIncentives] = useState<InitiativeEntry[]>([]);
  const [penaltyOpen, setPenaltyOpen] = useState(false);
  const [penaltyPolicyId, setPenaltyPolicyId] = useState('');
  const [penaltyReason, setPenaltyReason] = useState('');
  const [penaltyAmount, setPenaltyAmount] = useState('');
  const [penaltyPolicies, setPenaltyPolicies] = useState<PenaltyPolicy[]>([]);
  const [penalties, setPenalties] = useState<Penalty[]>([]);
  const [removingIncentiveId, setRemovingIncentiveId] = useState<string | null>(null);
  const [savedBatches, setSavedBatches] = useState<PayrollBatch[]>([]);
  const [batchesLoading, setBatchesLoading] = useState(false);
  const [deletingBatchId, setDeletingBatchId] = useState<string | null>(null);
  const [exportingPayout, setExportingPayout] = useState(false);

  const bounds = useMemo(() => monthBounds(month), [month]);
  const payoutSummary = useMemo(() => {
    const unmarkedClasses = classes.filter((item) => item.attendanceStatusSummary === 'UNMARKED').length;
    const classPayout = batch?.lineItems.reduce(
      (sum, item) => sum
        + Number(item.classEarnings)
        + Number(item.durationEarnings)
        + Number(item.studentEarnings)
        + Number(item.revenueShareEarnings),
      0,
    ) ?? 0;
    return {
      markedClasses: classes.length - unmarkedClasses,
      unmarkedClasses,
      classPayout,
      totalPayout: batch?.totalNet ?? 0,
    };
  }, [batch, classes]);
  const filteredMentors = useMemo(() => {
    const query = mentorSearch.trim().toLowerCase();
    if (!query) return mentors;
    return mentors.filter((mentor) =>
      `${mentor.firstName} ${mentor.lastName}`.toLowerCase().includes(query) ||
      mentor.email.toLowerCase().includes(query) ||
      mentor.phone.toLowerCase().includes(query)
    );
  }, [mentorSearch, mentors]);
  const payrollPlanOptions = useMemo(() => plans.map((plan) => ({
    value: plan.id,
    label: plan.name,
    description: `${plan.code} · ${plan.compensationModel.replaceAll('_', ' ')} · ${formatCurrency(planUnitRate(plan))} · v${plan.version}`,
    keywords: `${plan.code} ${plan.compensationModel} version ${plan.version}`,
  })), [plans]);
  const draftBatches = useMemo(() => savedBatches.filter((item) => item.status === 'DRAFT'), [savedBatches]);
  const historyBatches = useMemo(() => savedBatches.filter((item) => item.status !== 'DRAFT'), [savedBatches]);

  const loadMentors = useCallback(async () => {
    const response = await fetch('/api/mentors');
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error || 'Unable to load mentors.');
    setMentors(result.mentors);
    if (!mentorsInitialized.current && result.mentors[0]) {
      mentorsInitialized.current = true;
      setMentorId(result.mentors[0].id);
      setMentorSearch(`${result.mentors[0].firstName} ${result.mentors[0].lastName}`);
    }
  }, []);

  const loadReferenceData = useCallback(async () => {
    const dashboardResponse = await fetch('/api/dashboard');
    const dashboard = await dashboardResponse.json();
    if (!dashboardResponse.ok || !dashboard.success) throw new Error(dashboard.error || 'Unable to load payroll data.');
    setBranches(dashboard.data.branches);
    const subjectsResponse = await fetch('/api/records?type=subject');
    const subjectsResult = await subjectsResponse.json();
    if (subjectsResponse.ok && subjectsResult.success) setSubjects(subjectsResult.records);
    const plansResponse = await fetch('/api/payroll/plans');
    const plansResult = await plansResponse.json();
    if (!plansResponse.ok || !plansResult.success) throw new Error(plansResult.error || 'Unable to load payroll plans.');
    setPlans(plansResult.plans);
  }, []);

  const loadSavedBatches = useCallback(async () => {
    setBatchesLoading(true);
    try {
      const response = await fetch('/api/payroll/batches');
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Unable to load saved payouts.');
      setSavedBatches(result.batches);
    } finally {
      setBatchesLoading(false);
    }
  }, []);

  const loadClasses = useCallback(async () => {
    if (!mentorId) return;
    const response = await fetch(`/api/classes?mentorId=${encodeURIComponent(mentorId)}&startDate=${encodeURIComponent(bounds.startDate)}&endDate=${encodeURIComponent(bounds.endDate)}`);
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error || 'Unable to load classes.');
    setClasses(result.classes);
  }, [mentorId, bounds.startDate, bounds.endDate]);

  const openSessionEditor = (classEvent: ClassEvent) => {
    const existing = sessionPayrollOverrides[classEvent.id];
    const payrollPlanId = existing?.payrollPlanId
      || classPayrollPlanOverrides[classEvent.id]
      || classEvent.mappedPayrollPlanId
      || '';
    const plan = plans.find((item) => item.id === payrollPlanId);
    setEditingClass(classEvent);
    setSessionOverrideForm({
      payrollPlanId,
      unitRate: existing ? String(existing.unitRate) : String(planUnitRate(plan)),
      payoutFactor: existing ? String(existing.payoutFactor) : '1',
    });
  };

  const applySessionOverride = () => {
    if (!editingClass) return;
    const unitRate = Number(sessionOverrideForm.unitRate);
    const payoutFactor = Number(sessionOverrideForm.payoutFactor);
    if (!sessionOverrideForm.payrollPlanId) throw new Error('Select the payroll plan to use for this session.');
    if (!sessionOverrideForm.unitRate.trim() || !Number.isFinite(unitRate) || unitRate < 0) throw new Error('Enter a valid session price of zero or more.');
    if (!sessionOverrideForm.payoutFactor.trim() || !Number.isFinite(payoutFactor) || payoutFactor < 0) throw new Error('Enter a valid payout factor of zero or more.');
    setSessionPayrollOverrides((current) => ({
      ...current,
      [editingClass.id]: { payrollPlanId: sessionOverrideForm.payrollPlanId, unitRate, payoutFactor },
    }));
    setBatch(null);
    setEditingClass(null);
    setNotice({ type: 'success', message: 'Session payout override saved. Calculate payout to review the updated amount.' });
  };

  const clearSessionOverride = () => {
    if (!editingClass) return;
    setSessionPayrollOverrides((current) => {
      const next = { ...current };
      delete next[editingClass.id];
      return next;
    });
    setBatch(null);
    setEditingClass(null);
    setNotice({ type: 'success', message: 'Session payout override removed. The mapped payroll plan will be used again.' });
  };

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const current = new Date();
      setMonth(`${current.getUTCFullYear()}-${String(current.getUTCMonth() + 1).padStart(2, '0')}`);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void Promise.all([loadMentors(), loadReferenceData()]).catch((error: unknown) => setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to load payout data.' }));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadMentors, loadReferenceData]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadSavedBatches().catch((error: unknown) => setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to load saved payouts.' }));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadSavedBatches]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadClasses().catch((error: unknown) => setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to load classes.' }));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadClasses]);

  const loadAdjustments = useCallback(async () => {
    if (!mentorId) {
      setIncentives([]);
      setPenalties([]);
      return;
    }
    const [initiativePlansResponse, initiativesResponse, policiesResponse, penaltiesResponse] = await Promise.all([
      fetch('/api/payroll/initiatives/plans'),
      fetch(`/api/payroll/initiatives?startDate=${encodeURIComponent(bounds.startDate)}&endDate=${encodeURIComponent(bounds.endDate)}&mentorId=${encodeURIComponent(mentorId)}`),
      fetch('/api/penalty-policies'),
      fetch(`/api/penalties?mentorId=${encodeURIComponent(mentorId)}`),
    ]);
    const [initiativePlansResult, initiativesResult, policiesResult, penaltiesResult] = await Promise.all([
      initiativePlansResponse.json(), initiativesResponse.json(), policiesResponse.json(), penaltiesResponse.json(),
    ]);
    if (!initiativePlansResponse.ok || !initiativePlansResult.success) throw new Error(initiativePlansResult.error || 'Unable to load incentive plans.');
    if (!initiativesResponse.ok || !initiativesResult.success) throw new Error(initiativesResult.error || 'Unable to load incentives.');
    if (!policiesResponse.ok || !policiesResult.success) throw new Error(policiesResult.error || 'Unable to load penalty policies.');
    if (!penaltiesResponse.ok) throw new Error(penaltiesResult.error || 'Unable to load penalties.');
    setInitiativePlans(initiativePlansResult.plans.filter((plan: InitiativePlan) => plan.isActive !== false));
    setIncentives(initiativesResult.entries);
    setPenaltyPolicies(policiesResult.policies.filter((policy: PenaltyPolicy) => policy.isActive !== false));
    setPenalties(penaltiesResult);
  }, [bounds.endDate, bounds.startDate, mentorId]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void loadAdjustments().catch((error: unknown) => setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to load payout adjustments.' }));
    }, 0);
    return () => window.clearTimeout(timer);
  }, [loadAdjustments]);

  const addClass = async () => {
    const response = await fetch('/api/classes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...classForm, mentorId, durationMinutes: Number(classForm.durationMinutes), studentIds: [] }),
    });
    const result = await response.json();
    if (!response.ok || !result.success) throw new Error(result.error || 'Unable to add class.');
    setAddingClass(false);
    await loadClasses();
    setNotice({ type: 'success', message: 'Class added to this payout period.' });
  };

  const calculate = async (persist = false) => {
    if (!mentorId) throw new Error('Select a mentor before calculating.');
    const response = await fetch('/api/payroll/calculate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ periodId: `single-${month}`, ...bounds, mentorIds: [mentorId], classPayrollPlanOverrides, sessionPayrollOverrides, excludedClassIds, persist }),
    });
    const result = await response.json();
    if (!response.ok || result.error) throw new Error(result.error || 'Unable to calculate payout. Configure an active payroll plan first.');
    setBatch(result);
    setIsPreview(!persist);
    if (persist) {
      await loadSavedBatches();
      setNotice({ type: 'success', message: `${result.batchNumber} was created as a draft.` });
    } else {
      setNotice({ type: 'success', message: 'Payout calculated. Review it, then create a draft when ready.' });
    }
  };

  const deleteDraftBatch = async (savedBatch: PayrollBatch) => {
    const mentorNames = savedBatch.lineItems.map((item) => item.mentorName).filter(Boolean).join(', ') || 'the selected mentor';
    if (!window.confirm(`Delete draft ${savedBatch.batchNumber} for ${mentorNames}? This permanently removes the complete generated payout and all of its payout lines.`)) return;
    setDeletingBatchId(savedBatch.id);
    try {
      const response = await fetch('/api/payroll/batches', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ batchId: savedBatch.id }),
      });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Unable to delete the draft payout.');
      if (batch?.id === savedBatch.id) { setBatch(null); setIsPreview(false); }
      await loadSavedBatches();
      setNotice({ type: 'success', message: `${result.batchNumber} and its complete payout were deleted.` });
    } finally {
      setDeletingBatchId(null);
    }
  };

  const approve = async () => {
    if (!batch) return;
    const response = await fetch('/api/payroll/approve', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ batchId: batch.id, approverId: 'current-admin', approverName: 'Administrator', action: 'APPROVE' }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to approve payout.');
    setBatch(result);
    setNotice({ type: 'success', message: 'Payout approved. Lock it to generate the official mentor payslip.' });
  };

  const lock = async () => {
    if (!batch) return;
    const response = await fetch('/api/payroll/lock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ batchId: batch.id, lockedBy: 'Administrator' }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to finalize payout.');
    setBatch({ ...batch, status: 'LOCKED' });
    setNotice({ type: 'success', message: 'Payout finalized and the official payslip is now available to the mentor.' });
  };

  const addIncentive = async () => {
    const selectedPlan = initiativePlans.find((plan) => plan.id === incentivePlanId);
    const amount = selectedPlan ? selectedPlan.amount : Number(incentiveAmount);
    const name = selectedPlan ? selectedPlan.name : incentiveReason.trim();
    if (!name || !Number.isFinite(amount) || amount <= 0) throw new Error('Select an incentive type or enter a custom name and positive amount.');
    const response = await fetch('/api/payroll/initiatives', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mentorId, planId: selectedPlan?.id, name, amount, count: 1, payoutFactor: selectedPlan?.payoutFactor || 1, periodStart: bounds.startDate, periodEnd: bounds.endDate }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to add incentive.');
    setIncentiveOpen(false);
    setIncentivePlanId('');
    setIncentiveReason('');
    setIncentiveAmount('');
    setBatch(null);
    await loadAdjustments();
    setNotice({ type: 'success', message: 'Incentive added. Calculate the payout to include it.' });
  };

  const removeIncentive = async (incentive: InitiativeEntry) => {
    const currentDraft = batch?.status === 'DRAFT' ? batch : null;
    const warning = currentDraft
      ? ` This will also delete the current draft ${currentDraft.batchNumber}, so it cannot be submitted with the removed incentive.`
      : '';
    if (!window.confirm(`Remove the ${incentive.name} incentive (${formatCurrency(incentive.totalAmount)})?${warning}`)) return;
    setRemovingIncentiveId(incentive.id);
    try {
      if (currentDraft) {
        const draftResponse = await fetch('/api/payroll/batches', {
          method: 'DELETE', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ batchId: currentDraft.id }),
        });
        const draftResult = await draftResponse.json();
        if (!draftResponse.ok || !draftResult.success) throw new Error(draftResult.error || 'Unable to clear the current draft payout.');
        setBatch(null);
        await loadSavedBatches();
      } else if (batch) {
        throw new Error('This payout is no longer a draft. Its incentive cannot be removed.');
      }
      const response = await fetch(`/api/payroll/initiatives?id=${encodeURIComponent(incentive.id)}&mentorId=${encodeURIComponent(mentorId)}`, { method: 'DELETE' });
      const result = await response.json();
      if (!response.ok || !result.success) throw new Error(result.error || 'Unable to remove incentive.');
      await loadAdjustments();
      setNotice({ type: 'success', message: 'Incentive removed. Calculate a new payout when ready.' });
    } finally {
      setRemovingIncentiveId(null);
    }
  };

  const selectIncentiveType = (id: string) => {
    const selectedPlan = initiativePlans.find((plan) => plan.id === id);
    setIncentivePlanId(id);
    setIncentiveReason(selectedPlan ? selectedPlan.name : '');
    setIncentiveAmount(selectedPlan ? String(selectedPlan.amount) : '');
  };

  const selectPenaltyType = (id: string) => {
    const policy = penaltyPolicies.find((item) => item.id === id);
    setPenaltyPolicyId(id);
    setPenaltyReason(policy ? policy.name : '');
    setPenaltyAmount(policy ? String(policy.defaultAmount || policy.rateValue || '') : '');
  };

  const addPenalty = async () => {
    const mentor = mentors.find((item) => item.id === mentorId);
    const policy = penaltyPolicies.find((item) => item.id === penaltyPolicyId);
    const amount = Number(penaltyAmount);
    const reason = penaltyReason.trim();
    if (!mentor?.branchId) throw new Error('The selected mentor must have a branch before a penalty can be added.');
    if (!reason || !Number.isFinite(amount) || amount <= 0) throw new Error('Select a penalty type or enter a custom name and positive amount.');
    const response = await fetch('/api/penalties', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ mentorId, branchId: mentor.branchId, policyId: policy?.id, category: policy?.code || 'OTHER', reason, amount, approveImmediately: true }),
    });
    const result = await response.json();
    if (!response.ok) throw new Error(result.error || 'Unable to add penalty.');
    setPenaltyOpen(false);
    setPenaltyPolicyId('');
    setPenaltyReason('');
    setPenaltyAmount('');
    setBatch(null);
    await loadAdjustments();
    setNotice({ type: 'success', message: 'Approved penalty added. Calculate the payout to include it.' });
  };

  const exportPayout = async () => {
    if (!batch) throw new Error('Calculate the payout before exporting it.');
    const mentor = mentors.find((item) => item.id === mentorId);
    if (!mentor) throw new Error('Select a mentor before exporting the payout.');

    setExportingPayout(true);
    try {
      const XLSX = await import('xlsx');
      const plansById = new Map(plans.map((plan) => [plan.id, plan]));
      const uniqueClasses = Array.from(new Map(classes.map((item) => [item.id, item])).values());
      const sessionRows = uniqueClasses.map((classEvent) => {
        const isExcluded = excludedClassIds.includes(classEvent.id);
        const hasPresent = classEvent.students.some((student) => student.attendanceStatus === 'PRESENT' || student.attendanceStatus === 'LATE');
        const hasBillable = hasBillableAbsence(classEvent);
        const sessionOverride = sessionPayrollOverrides[classEvent.id];
        const planId = isExcluded
          ? undefined
          : sessionOverride?.payrollPlanId
          || (hasBillable
            ? classPayrollPlanOverrides[classEvent.id]
            : hasPresent
              ? classEvent.mappedPayrollPlanId
              : undefined);
        const plan = planId ? plansById.get(planId) : undefined;
        const statusIsPayable = Boolean(plan?.payableClassStatuses.includes(classEvent.status));
        const isPayable = Boolean(plan && statusIsPayable && !isExcluded);
        const lateFactor = classEvent.isLateCancellation ? (plan?.lateCancellationPayPercent || 0) / 100 : 1;
        const groupFactor = classEvent.isGroup ? (plan?.groupMultiplier || 1) : 1;
        const paidStudents = classEvent.students.filter((student) => ['PRESENT', 'LATE', 'ABSENT_BILLABLE'].includes(student.attendanceStatus)).length;
        const baseRate = plan ? Number(plan.subjectRates?.[classEvent.subjectId] ?? plan.branchRates?.[classEvent.branchId] ?? plan.defaultClassRate) : 0;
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
            payoutFactor = overriddenFactor ?? (groupFactor * lateFactor);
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
            payoutFactor = overriddenFactor ?? ((Number(plan.revenuePercentage) / 100) * lateFactor);
            quantity = 1;
            sessionPayout = unitRate * payoutFactor;
            calculation = 'revenue basis × percentage × factor';
          } else if (plan.compensationModel === 'HYBRID') {
            const hybridFactor = overriddenFactor ?? (groupFactor * lateFactor);
            const hybridRate = overriddenRate ?? baseRate;
            const classAmount = hybridRate * hybridFactor;
            const durationAmount = (overriddenRate ?? Number(plan.hourlyRate)) * hybridFactor;
            const studentAmount = paidStudents * (overriddenRate ?? Number(plan.perStudentRate)) * hybridFactor;
            unitRate = hybridRate;
            payoutFactor = hybridFactor;
            quantity = 1;
            sessionPayout = classAmount + durationAmount + studentAmount;
            calculation = 'class + duration + student components';
          } else {
            calculation = 'Fixed salary is shown in payout summary, not per session';
          }
        } else if (isExcluded) {
          calculation = 'Removed from this payout';
        } else if (!plan) {
          calculation = hasBillable ? 'Billable plan not selected' : hasPresent ? 'Title Mapper plan not assigned' : 'Attendance is not payable';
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
      const classPayout = batch.lineItems.reduce((sum, item) => sum + Number(item.classEarnings) + Number(item.durationEarnings) + Number(item.studentEarnings) + Number(item.revenueShareEarnings), 0);
      const approvedPenalties = penalties.filter((item) => item.status === 'APPROVED');
      const adjustmentRows = [
        ...incentives.map((item) => ({ Type: 'Incentive / fixed payout', Name: item.name, 'Plan / category': item.planName || 'Custom', Quantity: item.count, 'Unit amount': roundMoney(item.amount), Factor: roundMoney(item.payoutFactor), Amount: roundMoney(item.totalAmount), Status: 'Included' })),
        ...approvedPenalties.map((item) => ({ Type: 'Penalty', Name: item.reason, 'Plan / category': item.category, Quantity: 1, 'Unit amount': roundMoney(item.amount), Factor: 1, Amount: -roundMoney(item.amount), Status: 'Approved and included' })),
      ];
      const payoutRows = batch.lineItems.map((item) => ({
        'Payroll plan': item.planName,
        'Compensation model': item.compensationModel,
        'Payable sessions': item.eligibleClassesCount,
        'Eligible minutes': item.eligibleDurationMinutes,
        'Fixed/base salary': roundMoney(item.baseSalaryAmount),
        'Per-class earnings': roundMoney(item.classEarnings),
        'Duration earnings': roundMoney(item.durationEarnings),
        'Per-student earnings': roundMoney(item.studentEarnings),
        'Revenue-share earnings': roundMoney(item.revenueShareEarnings),
        'Plan subtotal': roundMoney(Number(item.baseSalaryAmount) + Number(item.classEarnings) + Number(item.durationEarnings) + Number(item.studentEarnings) + Number(item.revenueShareEarnings)),
      }));
      const summaryRows = [
        { Item: 'Mentor', Amount: `${mentor.firstName} ${mentor.lastName}`, Notes: mentor.id },
        { Item: 'Payout', Amount: batch.batchNumber, Notes: batch.status },
        { Item: 'Period', Amount: month, Notes: `${formatDateTime(bounds.startDate).split(' at ')[0]} – ${formatDateTime(bounds.endDate).split(' at ')[0]}` },
        { Item: 'Unique sessions', Amount: uniqueClasses.length, Notes: 'Each class event appears once, regardless of student roster size.' },
        { Item: 'Present sessions', Amount: uniqueClasses.filter((item) => item.students.some((student) => student.attendanceStatus === 'PRESENT' || student.attendanceStatus === 'LATE')).length, Notes: '' },
        { Item: 'Absent sessions', Amount: uniqueClasses.filter(hasOnlyAbsentAttendance).length, Notes: 'Non-billable absences' },
        { Item: 'Absent billable sessions', Amount: uniqueClasses.filter(hasBillableAbsence).length, Notes: '' },
        { Item: 'Unmarked sessions', Amount: uniqueClasses.filter((item) => item.attendanceStatusSummary === 'UNMARKED').length, Notes: '' },
        { Item: 'Class payout', Amount: roundMoney(classPayout), Notes: 'Session earnings only' },
        { Item: 'Incentives / fixed payouts', Amount: roundMoney(incentives.reduce((sum, item) => sum + item.totalAmount, 0)), Notes: '' },
        { Item: 'Approved penalties', Amount: -roundMoney(approvedPenalties.reduce((sum, item) => sum + item.amount, 0)), Notes: '' },
        { Item: 'Total payout', Amount: roundMoney(batch.totalNet), Notes: 'Net payable in this generated payout' },
      ];
      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(summaryRows), 'Payout summary');
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(sessionRows), 'Unique sessions');
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(payoutRows), 'Plan totals');
      XLSX.utils.book_append_sheet(workbook, XLSX.utils.json_to_sheet(adjustmentRows), 'Adjustments');
      XLSX.writeFile(workbook, `single-payout-${month}-${mentor.id}-${batch.batchNumber}.xlsx`);
      setNotice({ type: 'success', message: 'Payroll workbook downloaded with unique sessions, calculations, and adjustments.' });
    } finally {
      setExportingPayout(false);
    }
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Single Payout</h1>
          <p className="text-xs text-slate-500 mt-1">Review one mentor’s monthly classes, incentives, deductions, approval, and payslip.</p>
        </div>
        {notice && <Alert type={notice.type} title={notice.type === 'success' ? 'Success' : 'Error'} message={notice.message} />}
        <Tabs
          tabs={[
            { id: 'payout', label: 'Create payout' },
            { id: 'drafts', label: 'Draft', count: draftBatches.length },
            { id: 'history', label: 'History', count: historyBatches.length },
          ]}
          activeTab={tab}
          onChange={(value) => setTab(value as 'payout' | 'drafts' | 'history')}
        />
        {tab === 'payout' ? <>
        <Card>
          <CardHeader title="1. Select mentor and month" />
          <CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
            <div className="relative">
              <label htmlFor="mentor-search" className="font-semibold text-slate-700">Mentor</label>
              <input
                id="mentor-search"
                type="search"
                value={mentorSearch}
                onChange={(event) => {
                  setMentorSearch(event.target.value);
                  setMentorMenuOpen(true);
                  setMentorId('');
                  setExcludedClassIds([]);
                  setClassPayrollPlanOverrides({});
                  setSessionPayrollOverrides({});
                  setBatch(null);
                }}
                onFocus={() => {
                  setMentorSearch('');
                  setMentorMenuOpen(true);
                }}
                onBlur={() => window.setTimeout(() => setMentorMenuOpen(false), 150)}
                placeholder="Search mentor by name, email, or phone"
                autoComplete="off"
                className="mt-1 w-full p-2 border rounded-lg font-normal"
              />
              {mentorMenuOpen && (
                <div className="absolute z-20 mt-1 max-h-60 w-full overflow-y-auto rounded-lg border border-slate-200 bg-white py-1 shadow-lg">
                  {filteredMentors.length > 0 ? filteredMentors.map((mentor) => (
                    <button
                      key={mentor.id}
                      type="button"
                      onMouseDown={(event) => event.preventDefault()}
                      onClick={() => {
                        setMentorId(mentor.id);
                        setMentorSearch(`${mentor.firstName} ${mentor.lastName}`);
                        setMentorMenuOpen(false);
                        setExcludedClassIds([]);
                        setClassPayrollPlanOverrides({});
                        setSessionPayrollOverrides({});
                        setBatch(null);
                      }}
                      className="block w-full px-3 py-2 text-left text-xs hover:bg-indigo-50"
                    >
                      <span className="font-semibold text-slate-800">{mentor.firstName} {mentor.lastName}</span>
                      <span className="block text-[11px] text-slate-500">{mentor.email || mentor.phone || 'No contact details'}</span>
                    </button>
                  )) : (
                    <p className="px-3 py-2 text-xs text-slate-500">No mentors found.</p>
                  )}
                </div>
              )}
            </div>
            <label className="font-semibold text-slate-700">Month<input type="month" value={month} onChange={(e) => { setMonth(e.target.value); setExcludedClassIds([]); setClassPayrollPlanOverrides({}); setSessionPayrollOverrides({}); setBatch(null); }} className="mt-1 w-full p-2 border rounded-lg font-normal" /></label>
            <div className="flex items-end"><Button variant="outline" size="sm" leftIcon={<RefreshCw className="w-4 h-4" />} onClick={() => void loadClasses()}>Refresh classes</Button></div>
          </CardContent>
        </Card>
        <Card>
          <CardHeader title="2. Classes in this payout period" subtitle={classes.length ? 'Present sessions use their Title Mapper plan. Choose a plan only for billable absences. Unmarked sessions can be removed from this payout without changing attendance.' : 'No classes found; administrators can add one below.'} />
          <CardContent>
            <div className="mb-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <div className="rounded-lg border border-emerald-100 bg-emerald-50/50 px-3 py-3"><p className="text-xs font-medium text-emerald-800">Marked classes</p><p className="mt-1 text-xl font-bold text-emerald-950">{payoutSummary.markedClasses}</p><p className="text-[11px] text-emerald-700">Attendance completed</p></div>
              <div className="rounded-lg border border-amber-100 bg-amber-50/50 px-3 py-3"><p className="text-xs font-medium text-amber-800">Unmarked classes</p><p className="mt-1 text-xl font-bold text-amber-950">{payoutSummary.unmarkedClasses}</p><p className="text-[11px] text-amber-700">Attendance needs review</p></div>
              <div className="rounded-lg border border-indigo-100 bg-indigo-50/50 px-3 py-3"><p className="text-xs font-medium text-indigo-800">Class payout</p><p className="mt-1 text-xl font-bold text-indigo-950">{batch ? formatCurrency(payoutSummary.classPayout) : '—'}</p><p className="text-[11px] text-indigo-700">Session earnings only</p></div>
              <div className="rounded-lg border border-slate-200 bg-slate-50 px-3 py-3"><p className="text-xs font-medium text-slate-700">Total payout</p><p className="mt-1 text-xl font-bold text-slate-950">{batch ? formatCurrency(payoutSummary.totalPayout) : '—'}</p><p className="text-[11px] text-slate-500">After incentives and penalties</p></div>
            </div>
            {excludedClassIds.length > 0 && <div className="mb-3 flex items-center justify-between rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900"><span>{excludedClassIds.length} unmarked class{excludedClassIds.length === 1 ? '' : 'es'} removed from this payout. Attendance records are unchanged.</span><Button size="sm" variant="ghost" onClick={() => { setExcludedClassIds([]); setBatch(null); }}>Restore all</Button></div>}
            <Table><TableHeader><TableRow><TableHead>Class</TableHead><TableHead>Subject</TableHead><TableHead>Date</TableHead><TableHead>Attendance</TableHead><TableHead>Payroll plan</TableHead><TableHead>Status</TableHead><TableHead>Action</TableHead></TableRow></TableHeader><TableBody>{classes.map((item) => {
              const billableAbsence = hasBillableAbsence(item);
              const isUnmarked = item.attendanceStatusSummary === 'UNMARKED';
              const isExcluded = excludedClassIds.includes(item.id);
              const sessionOverride = sessionPayrollOverrides[item.id];
              const overridePlan = plans.find((plan) => plan.id === sessionOverride?.payrollPlanId);
              return <TableRow key={item.id} className={isExcluded ? 'bg-slate-50 opacity-70' : undefined}><TableCell className="font-semibold">{item.title}</TableCell><TableCell>{item.subjectName}</TableCell><TableCell>{formatDateTime(item.startTime)}</TableCell><TableCell><div className="flex flex-wrap gap-1">{attendanceBadges(item).map(({ label, count }) => <Badge key={label} variant={label === 'Present' ? 'success' : label === 'Absent billable' ? 'warning' : 'neutral'} size="sm">{label} · {count}</Badge>)}</div></TableCell><TableCell>{isExcluded ? <span className="text-xs font-medium text-amber-700">Removed from this payout</span> : sessionOverride ? <div><span className="text-xs font-medium text-indigo-700">{overridePlan?.name || 'Manual session plan'}</span><span className="block text-[11px] text-indigo-600">Manual · {formatCurrency(sessionOverride.unitRate)} × {sessionOverride.payoutFactor}</span></div> : billableAbsence ? <SearchableSelect value={classPayrollPlanOverrides[item.id] || ''} options={payrollPlanOptions} onChange={(payrollPlanId) => { setClassPayrollPlanOverrides((current) => ({ ...current, [item.id]: payrollPlanId })); setBatch(null); }} placeholder="Select billable plan" searchPlaceholder="Search by plan name or code…" emptyMessage="No payroll plans match your search." ariaLabel={`Select billable payroll plan for ${item.title}`} className="w-64" /> : item.mappedPayrollPlanName ? <span className="text-xs font-medium text-emerald-700">{item.mappedPayrollPlanName}</span> : <span className="text-xs text-slate-500">{item.attendanceStatusSummary === 'UNMARKED' || item.attendanceStatusSummary === 'ALL_ABSENT' ? 'Not payable' : 'Not mapped'}</span>}</TableCell><TableCell><Badge variant={isExcluded ? 'warning' : 'neutral'} size="sm">{isExcluded ? 'Excluded' : item.status}</Badge></TableCell><TableCell><div className="flex flex-wrap gap-1"><Button size="sm" variant="ghost" leftIcon={<Pencil className="h-3.5 w-3.5" />} onClick={() => openSessionEditor(item)}>{sessionOverride ? 'Edit' : 'Edit payout'}</Button>{isUnmarked && (isExcluded ? <Button size="sm" variant="ghost" leftIcon={<RotateCcw className="h-3.5 w-3.5" />} onClick={() => { setExcludedClassIds((current) => current.filter((classId) => classId !== item.id)); setBatch(null); }}>Restore</Button> : <Button size="sm" variant="danger" leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => { setExcludedClassIds((current) => [...current, item.id]); setBatch(null); }}>Remove</Button>)}</div></TableCell></TableRow>;
            })}</TableBody></Table>
            <Button variant="outline" size="sm" className="mt-3" leftIcon={<Plus className="w-4 h-4" />} onClick={() => setAddingClass(true)}>Add class</Button>
          </CardContent>
        </Card>
        {addingClass && <Card><CardHeader title="Add class to payout" /><CardContent className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs"><input placeholder="Class title" value={classForm.title} onChange={(e) => setClassForm({ ...classForm, title: e.target.value })} className="p-2 border rounded-lg" /><select value={classForm.subjectId} onChange={(e) => setClassForm({ ...classForm, subjectId: e.target.value })} className="p-2 border rounded-lg"><option value="">Select subject</option>{subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}</select><select value={classForm.branchId} onChange={(e) => setClassForm({ ...classForm, branchId: e.target.value })} className="p-2 border rounded-lg"><option value="">Select branch</option>{branches.map((branch) => <option key={branch.id} value={branch.id}>{branch.name}</option>)}</select><input type="datetime-local" value={classForm.startTime} onChange={(e) => setClassForm({ ...classForm, startTime: e.target.value })} className="p-2 border rounded-lg" /><input type="number" min="1" value={classForm.durationMinutes} onChange={(e) => setClassForm({ ...classForm, durationMinutes: e.target.value })} className="p-2 border rounded-lg" /><div className="flex gap-2"><Button size="sm" variant="primary" onClick={() => void addClass().catch((error: unknown) => setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to add class.' }))}>Save class</Button><Button size="sm" variant="ghost" onClick={() => setAddingClass(false)}>Cancel</Button></div></CardContent></Card>}
        <Card><CardHeader title="3. Incentives, penalties, and approval" subtitle="Select a configured type or add a custom adjustment. Added entries appear below and are included on the next calculation." /><CardContent className="space-y-4 text-xs">
              <div className="flex flex-wrap gap-2"><Button variant="outline" size="sm" disabled={!mentorId} onClick={() => { setIncentiveOpen(true); setPenaltyOpen(false); }}>Add incentive</Button><Button variant="outline" size="sm" disabled={!mentorId} onClick={() => { setPenaltyOpen(true); setIncentiveOpen(false); }}>Add penalty</Button><Button variant="primary" size="sm" disabled={!mentorId} onClick={() => void calculate().catch((error: unknown) => setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to calculate payout.' }))}>Calculate payout</Button>{batch && <><Button variant="outline" size="sm" isLoading={exportingPayout} leftIcon={<Download className="h-4 w-4" />} onClick={() => void exportPayout().catch((error: unknown) => setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to export payout.' }))}>Export payroll</Button><span className="px-3 py-2 rounded-lg bg-slate-100">Status: <strong>{isPreview ? 'PREVIEW' : batch.status}</strong> · Net: <strong>{formatCurrency(batch.totalNet)}</strong></span>{isPreview ? <Button size="sm" variant="success" onClick={() => void calculate(true).catch((error: unknown) => setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to create payout draft.' }))}>Create draft</Button> : <>{batch.status === 'DRAFT' && <Button size="sm" variant="outline" onClick={() => void (async () => { const response = await fetch('/api/payroll/approve', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ batchId: batch.id, approverId: 'current-admin', approverName: 'Payroll preparer', action: 'SUBMIT' }) }); const result = await response.json(); if (!response.ok) throw new Error(result.error || 'Unable to submit payout.'); setBatch(result); setNotice({ type: 'success', message: 'Payout submitted for administrator approval.' }); })().catch((error: unknown) => setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to submit payout.' }))}>Submit for approval</Button>}{batch.status === 'SUBMITTED' && <Button size="sm" variant="success" onClick={() => void approve().catch((error: unknown) => setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to approve payout.' }))}>Approve payout</Button>}{batch.status === 'APPROVED' && <Button size="sm" variant="success" onClick={() => void lock().catch((error: unknown) => setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to finalize payout.' }))}>Finalize & generate payslip</Button>}</>}</>}</div>

          {incentiveOpen && <div className="rounded-xl border border-emerald-200 bg-emerald-50/50 p-4"><p className="mb-3 font-semibold text-emerald-900">Add incentive</p><div className="grid grid-cols-1 gap-2 sm:grid-cols-4"><select value={incentivePlanId} onChange={(event) => selectIncentiveType(event.target.value)} className="rounded-lg border p-2"><option value="">Custom incentive</option>{initiativePlans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} · {formatCurrency(plan.amount)}</option>)}</select><input value={incentiveReason} disabled={Boolean(incentivePlanId)} onChange={(event) => setIncentiveReason(event.target.value)} placeholder="Custom incentive name" className="rounded-lg border p-2 disabled:bg-slate-100" /><input value={incentiveAmount} disabled={Boolean(incentivePlanId)} onChange={(event) => setIncentiveAmount(event.target.value)} type="number" min="0" step="0.01" placeholder="Amount" className="rounded-lg border p-2 disabled:bg-slate-100" /><Button size="sm" variant="success" onClick={() => void addIncentive().catch((error: unknown) => setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to add incentive.' }))}>Add incentive</Button></div></div>}
          {penaltyOpen && <div className="rounded-xl border border-rose-200 bg-rose-50/50 p-4"><p className="mb-1 font-semibold text-rose-900">Add approved penalty</p><p className="mb-3 text-slate-600">This deduction is approved by the payroll administrator and will be included when the payout is calculated.</p><div className="grid grid-cols-1 gap-2 sm:grid-cols-4"><select value={penaltyPolicyId} onChange={(event) => selectPenaltyType(event.target.value)} className="rounded-lg border p-2"><option value="">Custom penalty</option>{penaltyPolicies.map((policy) => <option key={policy.id} value={policy.id}>{policy.name} · {formatCurrency(policy.defaultAmount || policy.rateValue || 0)}</option>)}</select><input value={penaltyReason} disabled={Boolean(penaltyPolicyId)} onChange={(event) => setPenaltyReason(event.target.value)} placeholder="Custom penalty name" className="rounded-lg border p-2 disabled:bg-slate-100" /><input value={penaltyAmount} onChange={(event) => setPenaltyAmount(event.target.value)} type="number" min="0" step="0.01" placeholder="Amount" className="rounded-lg border p-2" /><Button size="sm" variant="danger" onClick={() => void addPenalty().catch((error: unknown) => setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to add penalty.' }))}>Add penalty</Button></div></div>}

          <div className="grid gap-4 lg:grid-cols-2"><div className="rounded-xl border border-emerald-100"><div className="flex items-center justify-between border-b border-emerald-100 bg-emerald-50 px-3 py-2"><span className="font-semibold text-emerald-900">Added incentives</span><span className="font-bold text-emerald-800">+{formatCurrency(incentives.reduce((sum, item) => sum + item.totalAmount, 0))}</span></div><div className="divide-y divide-slate-100">{incentives.length ? incentives.map((item) => <div key={item.id} className="flex items-center justify-between gap-3 px-3 py-2"><span>{item.name}<span className="ml-1 text-slate-400">{item.planName ? '· configured' : '· custom'}</span></span><div className="flex items-center gap-2"><span className="font-semibold text-emerald-700">+{formatCurrency(item.totalAmount)}</span><Button size="sm" variant="ghost" isLoading={removingIncentiveId === item.id} leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => void removeIncentive(item).catch((error: unknown) => setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to remove incentive.' }))}>Remove</Button></div></div>) : <p className="px-3 py-5 text-slate-500">No incentives added for this payout period.</p>}</div></div><div className="rounded-xl border border-rose-100"><div className="flex items-center justify-between border-b border-rose-100 bg-rose-50 px-3 py-2"><span className="font-semibold text-rose-900">Approved penalties</span><span className="font-bold text-rose-800">-{formatCurrency(penalties.filter((item) => item.status === 'APPROVED').reduce((sum, item) => sum + item.amount, 0))}</span></div><div className="divide-y divide-slate-100">{penalties.filter((item) => item.status === 'APPROVED').length ? penalties.filter((item) => item.status === 'APPROVED').map((item) => <div key={item.id} className="flex items-center justify-between px-3 py-2"><span>{item.reason}<span className="ml-1 text-slate-400">· {item.category}</span></span><span className="font-semibold text-rose-700">-{formatCurrency(item.amount)}</span></div>) : <p className="px-3 py-5 text-slate-500">No approved penalties for this mentor.</p>}</div></div></div>
        </CardContent></Card>
        </> : <Card>
          <CardHeader
            title={tab === 'drafts' ? 'Draft payouts' : 'Payout history'}
            subtitle={tab === 'drafts'
              ? 'Drafts can be removed before submission. Deleting one removes the whole generated payout batch and every payout line in it.'
              : 'Submitted, approved, finalized, and paid payouts are retained as an auditable history and cannot be deleted.'}
            action={<Button variant="outline" size="sm" isLoading={batchesLoading} leftIcon={<RefreshCw className="h-4 w-4" />} onClick={() => void loadSavedBatches().catch((error: unknown) => setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to refresh saved payouts.' }))}>Refresh</Button>}
          />
          <CardContent>
            {(() => {
              const visibleBatches = tab === 'drafts' ? draftBatches : historyBatches;
              if (!visibleBatches.length) return <div className="rounded-lg border border-dashed border-slate-300 px-4 py-10 text-center text-sm text-slate-500">{tab === 'drafts' ? 'No draft payouts.' : 'No submitted or finalized payout history yet.'}</div>;
              return <Table><TableHeader><TableRow><TableHead>Payout</TableHead><TableHead>Mentor</TableHead><TableHead>Period</TableHead><TableHead>Classes</TableHead><TableHead>Net payout</TableHead><TableHead>Status</TableHead><TableHead>Created</TableHead><TableHead>Action</TableHead></TableRow></TableHeader><TableBody>{visibleBatches.map((savedBatch) => <TableRow key={savedBatch.id}><TableCell><p className="font-semibold text-slate-800">{savedBatch.batchNumber}</p><p className="text-[11px] text-slate-500">{savedBatch.lineItems.length} payout line{savedBatch.lineItems.length === 1 ? '' : 's'}</p></TableCell><TableCell>{savedBatch.lineItems.map((item) => <p key={item.id} className="text-xs text-slate-700">{item.mentorName}</p>)}</TableCell><TableCell className="text-xs">{formatDateTime(savedBatch.startDate).split(' at ')[0]} – {formatDateTime(savedBatch.endDate).split(' at ')[0]}</TableCell><TableCell>{savedBatch.totalEligibleClasses}</TableCell><TableCell className="font-semibold">{formatCurrency(savedBatch.totalNet)}</TableCell><TableCell><Badge variant={batchStatusVariant(savedBatch.status)} size="sm">{savedBatch.status}</Badge></TableCell><TableCell className="text-xs text-slate-600">{formatDateTime(savedBatch.createdAt)}</TableCell><TableCell>{savedBatch.status === 'DRAFT' ? <Button size="sm" variant="danger" isLoading={deletingBatchId === savedBatch.id} leftIcon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => void deleteDraftBatch(savedBatch).catch((error: unknown) => setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to delete draft payout.' }))}>Delete payout</Button> : <span className="text-xs text-slate-500">Protected history</span>}</TableCell></TableRow>)}</TableBody></Table>;
            })()}
          </CardContent>
        </Card>}
      </div>
      <Modal
        isOpen={Boolean(editingClass)}
        onClose={() => setEditingClass(null)}
        title="Edit session payout"
        subtitle={editingClass ? `${editingClass.title} · ${formatDateTime(editingClass.startTime)}` : undefined}
        maxWidth="lg"
        footer={<><Button variant="ghost" onClick={() => setEditingClass(null)}>Cancel</Button>{editingClass && sessionPayrollOverrides[editingClass.id] && <Button variant="danger" onClick={clearSessionOverride}>Remove override</Button>}<Button variant="primary" onClick={() => { try { applySessionOverride(); } catch (error) { setNotice({ type: 'error', message: error instanceof Error ? error.message : 'Unable to save the session override.' }); } }}>Save override</Button></>}
      >
        <div className="space-y-4 text-sm">
          <p className="rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2 text-xs text-indigo-900">This applies only to this payout calculation. It does not change the Title Mapper, the original payroll plan, attendance, or the class record.</p>
          {editingClass?.attendanceStatusSummary === 'UNMARKED' && <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">This session is unmarked, so it remains non-payable until attendance is marked. You can prepare its override now.</p>}
          <label className="block font-semibold text-slate-700">Payroll plan<select value={sessionOverrideForm.payrollPlanId} onChange={(event) => { const plan = plans.find((item) => item.id === event.target.value); setSessionOverrideForm((current) => ({ ...current, payrollPlanId: event.target.value, unitRate: String(planUnitRate(plan)) })); }} className="mt-1 w-full rounded-lg border border-slate-300 p-2 font-normal"><option value="">Select payroll plan</option>{plans.map((plan) => <option key={plan.id} value={plan.id}>{plan.name} · {plan.code}</option>)}</select></label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="block font-semibold text-slate-700">Session price<input type="number" min="0" step="0.01" value={sessionOverrideForm.unitRate} onChange={(event) => setSessionOverrideForm((current) => ({ ...current, unitRate: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 p-2 font-normal" /></label>
            <label className="block font-semibold text-slate-700">Payout factor<input type="number" min="0" step="0.01" value={sessionOverrideForm.payoutFactor} onChange={(event) => setSessionOverrideForm((current) => ({ ...current, payoutFactor: event.target.value }))} className="mt-1 w-full rounded-lg border border-slate-300 p-2 font-normal" /></label>
          </div>
          <div className="rounded-lg bg-slate-50 px-3 py-3 text-sm text-slate-700">Estimated session payout: <strong>{formatCurrency((Number(sessionOverrideForm.unitRate) || 0) * (Number(sessionOverrideForm.payoutFactor) || 0))}</strong></div>
        </div>
      </Modal>
    </AppShell>
  );
}
