"use client";

import { useEffect, useState } from "react";
import { Pencil, Plus, RotateCcw, Trash2, X } from "lucide-react";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Card, CardContent, CardHeader } from "../ui/Card";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "../ui/Table";
import { formatCurrency, formatDateTime } from "../../lib/utils/formatters";
import { ClassEvent } from "../../lib/types/models";
import { InitiativeEntry, PayrollPlan, Penalty } from "../../lib/types/payroll";
import { CombinedEmployeeLine, EmployeeOverrideValues } from "./CombinedEmployeeReviewModal";

export type SessionPayrollOverride = {
  payrollPlanId?: string;
  unitRate: number;
  payoutFactor: number;
};

export type MentorOverrideState = {
  excludedClassIds: string[];
  classPayrollPlanOverrides: Record<string, string>;
  sessionPayrollOverrides: Record<string, SessionPayrollOverride>;
};

export type CombinedMentorLine = CombinedEmployeeLine & {
  linkedMentor?: boolean;
  mentorClasses?: number;
  mentorTeachingPayout: number;
  mentorBonus?: number;
};

interface CombinedMentorReviewModalProps {
  isOpen: boolean;
  month: string;
  line: CombinedMentorLine | null;
  employeeOverride?: EmployeeOverrideValues;
  mentorOverrides: MentorOverrideState;
  readOnly?: boolean;
  onClose: () => void;
  onUpdateMentorOverrides: (next: MentorOverrideState) => void;
  onRecalculate: (
    employeeId?: string | null,
    empOverride?: EmployeeOverrideValues,
    mentorOverrideNext?: MentorOverrideState,
  ) => Promise<void>;
}

function monthRange(month: string) {
  const [year, num] = month.split("-").map(Number);
  return {
    start: new Date(Date.UTC(year, num - 1, 1)).toISOString(),
    end: new Date(Date.UTC(year, num, 0, 23, 59, 59, 999)).toISOString(),
  };
}

function statusText(event: ClassEvent) {
  if (event.students.some((s) => s.attendanceStatus === "ABSENT_BILLABLE")) {
    return "Absent billable";
  }
  if (event.attendanceStatusSummary === "UNMARKED") return "Unmarked";
  if (event.attendanceStatusSummary === "ALL_ABSENT") return "Absent";
  return "Present";
}

export function CombinedMentorReviewModal({
  isOpen,
  month,
  line,
  employeeOverride,
  mentorOverrides,
  readOnly = false,
  onClose,
  onUpdateMentorOverrides,
  onRecalculate,
}: CombinedMentorReviewModalProps) {
  const [loading, setLoading] = useState(false);
  const [classes, setClasses] = useState<ClassEvent[]>([]);
  const [payrollPlans, setPayrollPlans] = useState<PayrollPlan[]>([]);
  const [initiatives, setInitiatives] = useState<InitiativeEntry[]>([]);
  const [penalties, setPenalties] = useState<Penalty[]>([]);
  const [error, setError] = useState<string | null>(null);

  // Linked employee variable override
  const [varPercent, setVarPercent] = useState("0");
  const [varAmount, setVarAmount] = useState("0");
  const [empBonus, setEmpBonus] = useState("0");

  // Session override editor
  const [editingSession, setEditingSession] = useState<ClassEvent | null>(null);
  const [overridePlanId, setOverridePlanId] = useState("");
  const [overrideUnitRate, setOverrideUnitRate] = useState("0");
  const [overrideFactor, setOverrideFactor] = useState("1");

  // Quick add initiative / penalty
  const [addingInitiative, setAddingInitiative] = useState(false);
  const [initName, setInitName] = useState("");
  const [initAmount, setInitAmount] = useState("");
  const [addingPenalty, setAddingPenalty] = useState(false);
  const [penReason, setPenReason] = useState("");
  const [penAmount, setPenAmount] = useState("");
  const [initialMentorSnapshot, setInitialMentorSnapshot] = useState<MentorOverrideState | null>(null);

  const loadMentorDetails = async () => {
    if (!line?.mentorId || !month) return;
    setLoading(true);
    setError(null);
    try {
      const range = monthRange(month);
      const [clsRes, planRes, initRes, penRes] = await Promise.all([
        fetch(
          `/api/classes?mentorId=${encodeURIComponent(line.mentorId)}&startDate=${encodeURIComponent(range.start)}&endDate=${encodeURIComponent(range.end)}`,
        ).then((r) => r.json()),
        fetch("/api/payroll/plans").then((r) => r.json()),
        fetch(
          `/api/payroll/initiatives?startDate=${encodeURIComponent(range.start)}&endDate=${encodeURIComponent(range.end)}&mentorId=${encodeURIComponent(line.mentorId)}`,
        ).then((r) => r.json()),
        fetch(
          `/api/penalties?mentorId=${encodeURIComponent(line.mentorId)}&month=${encodeURIComponent(month)}`,
        ).then((r) => r.json()),
      ]);
      setClasses(Array.isArray(clsRes?.classes) ? clsRes.classes : []);
      setPayrollPlans(Array.isArray(planRes?.plans) ? planRes.plans : Array.isArray(planRes) ? planRes : []);
      setInitiatives(Array.isArray(initRes?.entries) ? initRes.entries : []);
      setPenalties(Array.isArray(penRes) ? penRes : []);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to load mentor review details.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (!isOpen || !line?.mentorId || !month) return;
    setInitialMentorSnapshot(mentorOverrides);
    setVarPercent(String(employeeOverride?.variablePercent ?? line.variablePercent ?? 0));
    setVarAmount(String(employeeOverride?.variableAmount ?? line.variableAmount ?? line.baseVariableAmount ?? 0));
    setEmpBonus(String(employeeOverride?.bonusAmount ?? line.employeeBonus ?? 0));
    setEditingSession(null);
    setAddingInitiative(false);
    setAddingPenalty(false);
    void loadMentorDetails();
  }, [isOpen, line?.mentorId, month]);

  if (!isOpen || !line || !line.mentorId) return null;

  const isLinked = Boolean(line.linkedMentor || line.employeeId);
  const markedCount = classes.filter((c) => c.attendanceStatusSummary !== "UNMARKED").length;
  const unmarkedCount = classes.filter((c) => c.attendanceStatusSummary === "UNMARKED").length;
  const activePenalties = penalties.filter((p) => p.status === "APPROVED" || p.status === "APPLIED");
  const range = monthRange(month);

  const handleSaveInitiative = async () => {
    if (!initName.trim() || !Number(initAmount)) return;
    setLoading(true);
    try {
      const res = await fetch("/api/payroll/initiatives", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mentorId: line.mentorId,
          name: initName.trim(),
          amount: Number(initAmount),
          count: 1,
          payoutFactor: 1,
          periodStart: range.start,
          periodEnd: range.end,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Unable to add incentive.");
      setInitName("");
      setInitAmount("");
      setAddingInitiative(false);
      await loadMentorDetails();
      await triggerRecalculate();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to add incentive.");
    } finally {
      setLoading(false);
    }
  };

  const handleSavePenalty = async () => {
    if (!penReason.trim() || !Number(penAmount)) return;
    setLoading(true);
    try {
      const branchId = classes[0]?.branchId;
      if (!branchId) throw new Error("A branch is required to add a penalty.");
      const res = await fetch("/api/penalties", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mentorId: line.mentorId,
          branchId,
          category: "OTHER",
          reason: penReason.trim(),
          amount: Number(penAmount),
          approveImmediately: true,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to add penalty.");
      setPenReason("");
      setPenAmount("");
      setAddingPenalty(false);
      await loadMentorDetails();
      await triggerRecalculate();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to add penalty.");
    } finally {
      setLoading(false);
    }
  };

  const handleRemoveInitiative = async (entryId: string) => {
    if (!line?.mentorId) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/payroll/initiatives?id=${encodeURIComponent(entryId)}&mentorId=${encodeURIComponent(line.mentorId)}`,
        { method: "DELETE" },
      );
      const data = await res.json();
      if (!res.ok || !data.success) throw new Error(data.error || "Unable to remove incentive.");
      await loadMentorDetails();
      await triggerRecalculate();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to remove incentive.");
    } finally {
      setLoading(false);
    }
  };

  const handleReversePenalty = async (penaltyId: string) => {
    const reason = window.prompt("Reason for reversing penalty:") || "";
    if (!reason.trim()) return;
    setLoading(true);
    try {
      const res = await fetch(
        `/api/penalties?id=${encodeURIComponent(penaltyId)}&reason=${encodeURIComponent(reason)}`,
        { method: "DELETE" },
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Unable to reverse penalty.");
      await loadMentorDetails();
      await triggerRecalculate();
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to reverse penalty.");
    } finally {
      setLoading(false);
    }
  };

  const triggerRecalculate = async (nextMentorOverrides?: MentorOverrideState) => {
    await onRecalculate(
      line.employeeId,
      line.employeeId
        ? {
            variablePercent: Math.min(999.99, Math.max(0, Number(varPercent || 0))),
            variableAmount: Math.max(0, Number(varAmount || 0)),
            bonusAmount: Math.max(0, Number(empBonus || 0)),
          }
        : undefined,
      nextMentorOverrides || mentorOverrides,
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/40 p-4">
      <div className="flex max-h-[92vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl bg-white shadow-2xl">
        {/* Header */}
        <div className="flex flex-none items-center justify-between border-b p-5">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-lg font-bold text-slate-900">
                {line.personName} — payout review
              </h2>
              {isLinked && (
                <Badge variant="purple" size="sm">
                  Linked Mentor + Employee
                </Badge>
              )}
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              {month} · Mentor ID: {line.mentorCode || line.mentorId}
              {line.employeeCode ? ` · Employee ID: ${line.employeeCode}` : ""}
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<X className="h-4 w-4" />}
              onClick={onClose}
            >
              Close
            </Button>
          </div>
        </div>

        {/* Body */}
        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {error && (
            <div className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
              {error}
            </div>
          )}

          <div className="grid gap-5 lg:grid-cols-[1.55fr_1fr]">
            {/* Left Side: KPI Cards + Sessions Table */}
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <div className="rounded-lg border border-emerald-100 bg-emerald-50 p-3 text-xs">
                  <p className="text-emerald-700">Marked classes</p>
                  <strong className="text-xl text-emerald-900">{markedCount}</strong>
                  <p className="text-emerald-600">Attendance completed</p>
                </div>
                <div className="rounded-lg border border-amber-100 bg-amber-50 p-3 text-xs">
                  <p className="text-amber-700">Unmarked classes</p>
                  <strong className="text-xl text-amber-900">{unmarkedCount}</strong>
                  <p className="text-amber-600">Attendance needs review</p>
                </div>
                <div className="rounded-lg border border-indigo-100 bg-indigo-50 p-3 text-xs">
                  <p className="text-indigo-700">Class payout</p>
                  <strong className="text-xl text-indigo-900">
                    {formatCurrency(line.mentorTeachingPayout, "INR")}
                  </strong>
                  <p className="text-indigo-600">Session earnings only</p>
                </div>
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs">
                  <p className="text-slate-600">Total net payout</p>
                  <strong className="text-xl text-slate-900">
                    {formatCurrency(line.netPayable, "INR")}
                  </strong>
                  <p className="text-slate-500">
                    {isLinked ? "Employee + Mentor net" : "After adjustments"}
                  </p>
                </div>
              </div>

              {editingSession && (
                <Card className="border-indigo-200 bg-indigo-50/40">
                  <CardHeader
                    title={`Edit payout: ${editingSession.title}`}
                    subtitle="Override plan, unit rate, or payout factor for this session"
                  />
                  <CardContent className="grid grid-cols-1 sm:grid-cols-3 gap-2 text-xs">
                    <select
                      value={overridePlanId}
                      onChange={(e) => setOverridePlanId(e.target.value)}
                      className="p-2 bg-white border border-slate-200 rounded-lg"
                    >
                      <option value="">Keep mapped plan</option>
                      {payrollPlans.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name}
                        </option>
                      ))}
                    </select>
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={overrideUnitRate}
                      onChange={(e) => setOverrideUnitRate(e.target.value)}
                      placeholder="Unit rate"
                      className="p-2 bg-white border border-slate-200 rounded-lg"
                    />
                    <input
                      type="number"
                      min="0"
                      step="0.1"
                      value={overrideFactor}
                      onChange={(e) => setOverrideFactor(e.target.value)}
                      placeholder="Factor (e.g. 1)"
                      className="p-2 bg-white border border-slate-200 rounded-lg"
                    />
                    <div className="sm:col-span-3 flex justify-end gap-2">
                      <Button size="sm" variant="ghost" onClick={() => setEditingSession(null)}>
                        Cancel
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => {
                          const next: MentorOverrideState = {
                            ...mentorOverrides,
                            sessionPayrollOverrides: {
                              ...mentorOverrides.sessionPayrollOverrides,
                              [editingSession.id]: {
                                payrollPlanId: overridePlanId || undefined,
                                unitRate: Math.max(0, Number(overrideUnitRate || 0)),
                                payoutFactor: Math.max(0, Number(overrideFactor || 1)),
                              },
                            },
                          };
                          onUpdateMentorOverrides(next);
                          setEditingSession(null);
                          void triggerRecalculate(next);
                        }}
                      >
                        Apply Override
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              )}

              <div className="border border-slate-200 rounded-xl overflow-hidden">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Session</TableHead>
                      <TableHead>Date</TableHead>
                      <TableHead>Attendance</TableHead>
                      <TableHead>Payroll plan</TableHead>
                      {!readOnly && <TableHead>Action</TableHead>}
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {classes.length === 0 ? (
                      <TableRow>
                        <TableCell colSpan={5} className="text-center py-6 text-xs text-slate-500">
                          {loading ? "Loading sessions..." : "No sessions found for this month."}
                        </TableCell>
                      </TableRow>
                    ) : (
                      classes.map((event) => {
                        const excluded = mentorOverrides.excludedClassIds.includes(event.id);
                        const sessionOverride = mentorOverrides.sessionPayrollOverrides[event.id];
                        const overridePlan = payrollPlans.find(
                          (p) => p.id === sessionOverride?.payrollPlanId,
                        );
                        return (
                          <TableRow key={event.id} className={excluded ? "opacity-50" : undefined}>
                            <TableCell>
                              <p className="font-medium text-xs">{event.title}</p>
                              <p className="text-[11px] text-slate-500">{event.subjectName}</p>
                            </TableCell>
                            <TableCell className="text-xs">{formatDateTime(event.startTime)}</TableCell>
                            <TableCell>
                              <Badge
                                size="sm"
                                variant={
                                  event.attendanceStatusSummary === "UNMARKED" ? "warning" : "success"
                                }
                              >
                                {statusText(event)}
                              </Badge>
                            </TableCell>
                            <TableCell className="text-xs">
                              {sessionOverride ? (
                                <div>
                                  <span className="font-medium text-indigo-700">
                                    {overridePlan?.name || "Manual session plan"}
                                  </span>
                                  <span className="block text-[11px] text-indigo-600">
                                    {formatCurrency(sessionOverride.unitRate, "INR")} ×{" "}
                                    {sessionOverride.payoutFactor}
                                  </span>
                                </div>
                              ) : (
                                <span className="font-medium text-emerald-700">
                                  {event.mappedPayrollPlanName ||
                                    payrollPlans.find((p) => p.id === event.mappedPayrollPlanId)?.name ||
                                    "Not mapped"}
                                </span>
                              )}
                            </TableCell>
                            {!readOnly && (
                              <TableCell>
                                <div className="flex flex-col items-start gap-1">
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    leftIcon={<Pencil className="h-3.5 w-3.5" />}
                                    onClick={() => {
                                      setEditingSession(event);
                                      setOverridePlanId(
                                        sessionOverride?.payrollPlanId ||
                                          event.mappedPayrollPlanId ||
                                          "",
                                      );
                                      setOverrideUnitRate(String(sessionOverride?.unitRate ?? 0));
                                      setOverrideFactor(String(sessionOverride?.payoutFactor ?? 1));
                                    }}
                                  >
                                    Edit payout
                                  </Button>
                                  {event.attendanceStatusSummary === "UNMARKED" &&
                                    (excluded ? (
                                      <Button
                                        size="sm"
                                        variant="ghost"
                                        leftIcon={<RotateCcw className="h-3.5 w-3.5" />}
                                        onClick={() => {
                                          const next: MentorOverrideState = {
                                            ...mentorOverrides,
                                            excludedClassIds:
                                              mentorOverrides.excludedClassIds.filter(
                                                (id) => id !== event.id,
                                              ),
                                          };
                                          onUpdateMentorOverrides(next);
                                          void triggerRecalculate(next);
                                        }}
                                      >
                                        Restore
                                      </Button>
                                    ) : (
                                      <Button
                                        size="sm"
                                        variant="danger"
                                        leftIcon={<Trash2 className="h-3.5 w-3.5" />}
                                        onClick={() => {
                                          const next: MentorOverrideState = {
                                            ...mentorOverrides,
                                            excludedClassIds: [
                                              ...mentorOverrides.excludedClassIds,
                                              event.id,
                                            ],
                                          };
                                          onUpdateMentorOverrides(next);
                                          void triggerRecalculate(next);
                                        }}
                                      >
                                        Remove
                                      </Button>
                                    ))}
                                </div>
                              </TableCell>
                            )}
                          </TableRow>
                        );
                      })
                    )}
                  </TableBody>
                </Table>
              </div>
            </div>

            {/* Right Side Column */}
            <div className="space-y-4">
              {/* Linked Employee Payment Box (shown only if employee is linked to mentor) */}
              {isLinked && (
                <Card className="border-indigo-200 bg-indigo-50/40">
                  <CardHeader
                    title={
                      <div className="flex items-center justify-between gap-2">
                        <span>Employee Payment</span>
                        <Badge variant="purple" size="sm">
                          Linked
                        </Badge>
                      </div>
                    }
                    subtitle={`Employee ID: ${line.employeeCode || "Linked"} · Days: ${line.daysWorked ?? 0}/${line.totalWorkingDays ?? 0}`}
                  />
                  <CardContent className="space-y-2.5 text-xs">
                    <div className="flex justify-between">
                      <span className="text-slate-600">Employee salary</span>
                      <strong className="text-slate-900">
                        {formatCurrency(line.employeeSalary, "INR")}
                      </strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">Variable % (given)</span>
                      <strong>{Number(line.variablePercent ?? 0)}%</strong>
                    </div>
                    <div className="flex justify-between">
                      <span className="text-slate-600">TDS</span>
                      <strong className="text-rose-700">
                        -{formatCurrency(line.tdsAmount, "INR")}
                      </strong>
                    </div>
                    {!readOnly && (
                      <div className="border-t border-indigo-200/70 pt-2 space-y-2">
                        <div className="grid grid-cols-2 gap-2">
                          <label className="font-semibold text-slate-700">
                            Override Variable %
                            <input
                              type="number"
                              min="0"
                              max="999.99"
                              step="0.01"
                              value={varPercent}
                              onChange={(e) => setVarPercent(e.target.value)}
                              className="mt-1 w-full rounded border border-indigo-200 bg-white p-1.5 font-normal"
                            />
                          </label>
                          <label className="font-semibold text-slate-700">
                            Employee Bonus
                            <input
                              type="number"
                              min="0"
                              step="0.01"
                              value={empBonus}
                              onChange={(e) => setEmpBonus(e.target.value)}
                              className="mt-1 w-full rounded border border-indigo-200 bg-white p-1.5 font-normal"
                            />
                          </label>
                        </div>
                        <Button
                          size="sm"
                          variant="primary"
                          className="w-full"
                          isLoading={loading}
                          onClick={() => void triggerRecalculate()}
                        >
                          Apply Employee Payment Changes
                        </Button>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-indigo-200/70 pt-2 text-sm font-bold text-indigo-950">
                      <span>Employee Total</span>
                      <span>
                        {formatCurrency(
                          line.employeeSalary + Number(line.employeeBonus ?? 0),
                          "INR",
                        )}
                      </span>
                    </div>
                  </CardContent>
                </Card>
              )}

              {/* Incentives & Fixed Payout */}
              <Card>
                <CardHeader title="Incentives & fixed payout" />
                <CardContent className="space-y-3 text-xs">
                  {!readOnly && (
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={<Plus className="h-3.5 w-3.5" />}
                      onClick={() => setAddingInitiative((prev) => !prev)}
                    >
                      Add incentive or fixed payout
                    </Button>
                  )}

                  {addingInitiative && (
                    <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
                      <input
                        placeholder="Title (e.g. Demo Bonus)"
                        value={initName}
                        onChange={(e) => setInitName(e.target.value)}
                        className="w-full rounded border border-slate-300 bg-white p-1.5"
                      />
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="Amount"
                          value={initAmount}
                          onChange={(e) => setInitAmount(e.target.value)}
                          className="flex-1 rounded border border-slate-300 bg-white p-1.5"
                        />
                        <Button size="sm" variant="primary" onClick={() => void handleSaveInitiative()}>
                          Save
                        </Button>
                      </div>
                    </div>
                  )}

                  {initiatives.length ? (
                    initiatives.map((entry) => (
                      <div key={entry.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">{entry.name}</span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          <strong className="text-emerald-700">
                            +{formatCurrency(entry.totalAmount, "INR")}
                          </strong>
                          {!readOnly && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void handleRemoveInitiative(entry.id)}
                            >
                              Remove
                            </Button>
                          )}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="text-slate-500">No incentives for this period.</p>
                  )}
                </CardContent>
              </Card>

              {/* Penalties */}
              <Card>
                <CardHeader title="Penalties" />
                <CardContent className="space-y-3 text-xs">
                  {!readOnly && (
                    <Button
                      size="sm"
                      variant="outline"
                      leftIcon={<Plus className="h-3.5 w-3.5" />}
                      onClick={() => setAddingPenalty((prev) => !prev)}
                    >
                      Add penalty
                    </Button>
                  )}

                  {addingPenalty && (
                    <div className="space-y-2 rounded-lg border border-rose-200 bg-rose-50/50 p-2.5">
                      <input
                        placeholder="Reason"
                        value={penReason}
                        onChange={(e) => setPenReason(e.target.value)}
                        className="w-full rounded border border-slate-300 bg-white p-1.5"
                      />
                      <div className="flex gap-2">
                        <input
                          type="number"
                          min="0"
                          step="0.01"
                          placeholder="Amount"
                          value={penAmount}
                          onChange={(e) => setPenAmount(e.target.value)}
                          className="flex-1 rounded border border-slate-300 bg-white p-1.5"
                        />
                        <Button size="sm" variant="danger" onClick={() => void handleSavePenalty()}>
                          Add
                        </Button>
                      </div>
                    </div>
                  )}

                  {activePenalties.length ? (
                    activePenalties.map((pen) => (
                      <div key={pen.id} className="flex items-center justify-between gap-2">
                        <span className="truncate">{pen.reason}</span>
                        <span className="flex items-center gap-1.5 shrink-0">
                          <strong className="text-rose-700">
                            -{formatCurrency(pen.amount, "INR")}
                          </strong>
                          {!readOnly && pen.status === "APPROVED" && (
                            <Button
                              size="sm"
                              variant="ghost"
                              onClick={() => void handleReversePenalty(pen.id)}
                            >
                              Reverse
                            </Button>
                          )}
                        </span>
                      </div>
                    ))
                  ) : (
                    <p className="text-slate-500">No approved penalties for this period.</p>
                  )}
                </CardContent>
              </Card>
              {/* Penalties */}
            </div>
          </div>
        </div>

        {/* Sticky Bottom Bar matching Employee Review */}
        <div className="flex flex-none items-center justify-between gap-3 border-t border-slate-200 bg-white px-5 py-4">
          <p className="text-sm font-semibold text-slate-900">
            Total payout: {formatCurrency(line.netPayable, "INR")}
          </p>
          <div className="flex items-center gap-2">
            {!readOnly ? (
              <>
                <Button
                  variant="outline"
                  isLoading={loading}
                  onClick={() => void triggerRecalculate()}
                >
                  Recalculate
                </Button>
                <Button
                  variant="danger"
                  disabled={loading}
                  onClick={() => {
                    if (initialMentorSnapshot) {
                      onUpdateMentorOverrides(initialMentorSnapshot);
                    }
                    onClose();
                  }}
                >
                  Discard
                </Button>
                <Button
                  variant="primary"
                  isLoading={loading}
                  onClick={() => void triggerRecalculate().then(() => onClose())}
                >
                  Save
                </Button>
              </>
            ) : (
              <Button variant="outline" onClick={onClose}>
                Close
              </Button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
