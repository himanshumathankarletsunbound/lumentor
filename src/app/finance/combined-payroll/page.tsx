"use client";

import { useEffect, useMemo, useState } from "react";
import { Calculator, Download, Eye, Save, Send, Trash2, CheckCircle2 } from "lucide-react";
import { AppShell } from "../../../components/layout/AppShell";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import { Card, CardContent, CardHeader } from "../../../components/ui/Card";
import { formatCurrency } from "../../../lib/utils/formatters";
import {
  CombinedEmployeeReviewModal,
  EmployeeOverrideValues,
} from "../../../components/payroll/CombinedEmployeeReviewModal";
import {
  CombinedMentorReviewModal,
  MentorOverrideState,
} from "../../../components/payroll/CombinedMentorReviewModal";
import { exportMentorPayrollWorkbook } from "../../../lib/payroll/export-mentor-workbook";

type CombinedLine = {
  id?: string;
  personKey: string;
  employeeId?: string | null;
  mentorId?: string | null;
  personName: string;
  employeeCode?: string | null;
  mentorCode?: string | null;
  employeeSalary: number;
  fixedSalary?: number;
  proratedFixedSalary?: number;
  variablePay?: number;
  variablePercent?: number;
  variableAmount?: number;
  baseVariableAmount?: number;
  employeeBonus?: number;
  mentorTeachingPayout: number;
  mentorBonus?: number;
  bonusAmount: number;
  penaltyAmount: number;
  tdsEnabled?: boolean;
  tdsPercent?: number;
  tdsAmount: number;
  grossPayable: number;
  netPayable: number;
  linkedMentor?: boolean;
  mentorClasses?: number;
  daysWorked?: number;
  totalWorkingDays?: number;
  halfDays?: number;
  leaveDays?: number;
  reviewStatus?: "PENDING" | "APPROVED" | "CHANGES_REQUESTED";
  reviewNote?: string | null;
};

type CombinedBatch = {
  id: string;
  payrollId: string;
  month: string;
  status: string;
  reviewNote?: string | null;
  lines: CombinedLine[];
};

function monthName(value: string) {
  if (!/^\d{4}-\d{2}$/.test(value)) return value;
  const [year, month] = value.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", { month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
}

function statusVariant(status: string) {
  return status === "APPROVED" || status === "PAID"
    ? "success"
    : status === "SUBMITTED"
      ? "warning"
      : "info";
}

const emptyMentorOverrides = (): MentorOverrideState => ({
  excludedClassIds: [],
  classPayrollPlanOverrides: {},
  sessionPayrollOverrides: {},
});

export default function CombinedPayrollPage() {
  const [activeView, setActiveView] = useState<"cards" | "create" | "saved" | "approve">("cards");
  const [month, setMonth] = useState("");
  const [preview, setPreview] = useState<CombinedBatch | null>(null);
  const [batches, setBatches] = useState<CombinedBatch[]>([]);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [exportingMentorKey, setExportingMentorKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Per-person review state
  const [reviewingPersonKey, setReviewingPersonKey] = useState<string | null>(null);
  const [employeeOverrides, setEmployeeOverrides] = useState<Record<string, EmployeeOverrideValues>>({});
  const [mentorOverrides, setMentorOverrides] = useState<MentorOverrideState>(emptyMentorOverrides);

  const load = async () => {
    const response = await fetch("/api/combined-payroll");
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.success) {
      throw new Error(payload.error || "Unable to load combined payroll.");
    }
    setBatches(payload.batches || []);
  };

  useEffect(() => {
    void load().catch((error: unknown) =>
      setNotice(error instanceof Error ? error.message : "Unable to load combined payroll."),
    );
  }, []);

  const run = async (
    action: "CALCULATE" | "SAVE" | "SUBMIT",
    selectedMonth = month,
    overrideEmp?: Record<string, EmployeeOverrideValues>,
    overrideMentor?: MentorOverrideState,
  ) => {
    if (!selectedMonth) return;
    setLoading(true);
    setNotice(null);
    try {
      const response = await fetch("/api/combined-payroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          month: selectedMonth,
          action,
          employeeOverrides: overrideEmp || employeeOverrides,
          mentorOverrides: overrideMentor || mentorOverrides,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || "Unable to calculate combined payroll.");
      }
      setPreview(payload);
      if (action !== "CALCULATE") await load();
      setNotice(
        action === "CALCULATE"
          ? "Combined payroll calculated. No draft was created."
          : action === "SAVE"
            ? "Combined payroll saved as a draft."
            : "Combined payroll sent for approval.",
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to process combined payroll.");
    } finally {
      setLoading(false);
    }
  };

  const review = async (batch: CombinedBatch, action: "APPROVE" | "SEND_BACK") => {
    const note =
      action === "SEND_BACK"
        ? window.prompt("Add a note for the payroll preparer:") || ""
        : "";
    if (action === "SEND_BACK" && !note) return;
    setLoading(true);
    try {
      const response = await fetch("/api/combined-payroll", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: batch.id, action, note }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || "Unable to review payroll.");
      }
      await load();
      setPreview(payload);
      setNotice(
        action === "APPROVE"
          ? "Combined payroll approved."
          : "Combined payroll sent back for changes.",
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to review payroll.");
    } finally {
      setLoading(false);
    }
  };

  const reviewLine = async (
    batch: CombinedBatch,
    line: CombinedLine,
    action: "APPROVE_LINE" | "SEND_BACK_LINE",
  ) => {
    const note =
      action === "SEND_BACK_LINE"
        ? window.prompt(`Add a note for ${line.personName}:`) || ""
        : "";
    if (action === "SEND_BACK_LINE" && !note) return;
    setLoading(true);
    try {
      const response = await fetch("/api/combined-payroll", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: batch.id, lineId: line.id, action, note }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || "Unable to review payroll person.");
      }
      await load();
      setPreview(payload);
      setNotice(
        action === "APPROVE_LINE"
          ? `${line.personName} approved.`
          : `${line.personName} sent back for changes.`,
      );
    } catch (error) {
      setNotice(error instanceof Error ? error.message : "Unable to review payroll person.");
    } finally {
      setLoading(false);
    }
  };

  const deleteDraft = async (batch: CombinedBatch) => {
    if (!window.confirm(`Delete the ${monthName(batch.month)} combined payroll draft?`)) return;
    const response = await fetch(
      `/api/combined-payroll?id=${encodeURIComponent(batch.id)}`,
      { method: "DELETE" },
    );
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.success) {
      setNotice(payload.error || "Unable to delete draft.");
      return;
    }
    setBatches((current) => current.filter((item) => item.id !== batch.id));
    if (preview?.id === batch.id) setPreview(null);
    setNotice("Combined payroll draft deleted.");
  };

  const saved = useMemo(() => batches.filter((batch) => batch.status === "DRAFT"), [batches]);
  const approvals = useMemo(
    () =>
      batches.filter((batch) =>
        ["SUBMITTED", "APPROVED", "LOCKED", "PAID"].includes(batch.status),
      ),
    [batches],
  );
  const total = preview?.lines.reduce((sum, line) => sum + line.netPayable, 0) || 0;
  const backToCards = () => {
    setActiveView("cards");
    setPreview(null);
    setReviewingPersonKey(null);
  };

  const reviewingLine = useMemo(
    () => preview?.lines.find((line) => line.personKey === reviewingPersonKey) || null,
    [preview, reviewingPersonKey],
  );

  const isReviewReadOnly = Boolean(
    preview && ["SUBMITTED", "APPROVED", "LOCKED", "PAID"].includes(preview.status),
  );

  const handleApplyEmployeeOverride = async (
    employeeId: string,
    override: EmployeeOverrideValues,
    closeAfter = false,
  ) => {
    const nextOverrides = {
      ...employeeOverrides,
      [employeeId]: override,
    };
    setEmployeeOverrides(nextOverrides);
    const targetMonth = preview?.month || month;
    await run("CALCULATE", targetMonth, nextOverrides, mentorOverrides);
    if (closeAfter) {
      setReviewingPersonKey(null);
    }
  };

  const handleMentorRecalculate = async (
    employeeId?: string | null,
    empOverride?: EmployeeOverrideValues,
    mentorOverrideNext?: MentorOverrideState,
  ) => {
    let nextEmp = employeeOverrides;
    if (employeeId && empOverride) {
      nextEmp = { ...employeeOverrides, [employeeId]: empOverride };
      setEmployeeOverrides(nextEmp);
    }
    const nextMentor = mentorOverrideNext || mentorOverrides;
    if (mentorOverrideNext) {
      setMentorOverrides(mentorOverrideNext);
    }
    const targetMonth = preview?.month || month;
    await run("CALCULATE", targetMonth, nextEmp, nextMentor);
  };

  const exportCombinedPayroll = async () => {
    if (!preview) return;
    setExporting(true);
    setNotice(null);
    try {
      const targetMonth = preview.month || month;
      const [year, num] = targetMonth.split("-").map(Number);
      const start = new Date(Date.UTC(year, num - 1, 1)).toISOString();
      const end = new Date(Date.UTC(year, num, 0, 23, 59, 59, 999)).toISOString();

      const [XLSX, initRes, penRes] = await Promise.all([
        import("xlsx"),
        fetch(
          `/api/payroll/initiatives?startDate=${encodeURIComponent(start)}&endDate=${encodeURIComponent(end)}`,
        )
          .then((r) => r.json())
          .catch(() => ({ entries: [] })),
        fetch(`/api/penalties?month=${encodeURIComponent(targetMonth)}`)
          .then((r) => r.json())
          .catch(() => []),
      ]);

      const summaryRows = preview.lines.map((line) => ({
        Person: line.personName,
        Type: line.linkedMentor
          ? "Linked Mentor + Employee"
          : line.mentorId
            ? "Mentor"
            : "Employee",
        "Employee ID": line.employeeCode || "—",
        "Mentor ID": line.mentorCode || "—",
        "Days Worked": line.daysWorked ?? "—",
        "Total Working Days": line.totalWorkingDays ?? "—",
        "Eligible Classes": line.mentorClasses ?? 0,
        "Employee Salary": Number(line.employeeSalary || 0),
        "Teaching Payout": Number(line.mentorTeachingPayout || 0),
        "Employee Bonus": Number(line.employeeBonus || 0),
        "Incentives & Fixed Payouts": Number(line.mentorBonus || 0),
        "Total Bonus": Number(line.bonusAmount || 0),
        Penalties: -Number(line.penaltyAmount || 0),
        TDS: Number(line.tdsAmount || 0),
        "Gross Payable": Number(line.grossPayable || 0),
        "Net Payable": Number(line.netPayable || 0),
        "Review Status": line.reviewStatus || "PENDING",
      }));

      const initiativeRows = (Array.isArray(initRes?.entries) ? initRes.entries : []).map(
        (entry: {
          mentorName?: string;
          mentorId?: string;
          name?: string;
          count?: number;
          amount?: number;
          payoutFactor?: number;
          totalAmount?: number;
        }) => ({
          Mentor: entry.mentorName || entry.mentorId || "—",
          Title: entry.name || "—",
          Count: Number(entry.count || 1),
          "Unit Amount": Number(entry.amount || 0),
          "Payout Factor": Number(entry.payoutFactor || 1),
          "Total Amount": Number(entry.totalAmount || 0),
        }),
      );

      const penaltyRows = (Array.isArray(penRes) ? penRes : []).map(
        (pen: {
          mentorName?: string;
          category?: string;
          reason?: string;
          amount?: number;
          status?: string;
          createdAt?: string;
        }) => ({
          Mentor: pen.mentorName || "—",
          Category: pen.category || "—",
          Reason: pen.reason || "—",
          Amount: pen.status === "WAIVED" ? 0 : -Number(pen.amount || 0),
          "Original Amount": Number(pen.amount || 0),
          Status: pen.status || "—",
          Date: pen.createdAt ? pen.createdAt.slice(0, 10) : "—",
        }),
      );

      const workbook = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(summaryRows),
        "Combined summary",
      );
      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(
          initiativeRows.length
            ? initiativeRows
            : [{ Mentor: "No incentives or fixed payouts recorded for this month" }],
        ),
        "Incentives & Fixed Payouts",
      );
      XLSX.utils.book_append_sheet(
        workbook,
        XLSX.utils.json_to_sheet(
          penaltyRows.length
            ? penaltyRows
            : [{ Mentor: "No penalties recorded for this month" }],
        ),
        "Penalties",
      );

      XLSX.writeFile(
        workbook,
        `combined-payroll-${targetMonth}-${preview.payrollId || "preview"}.xlsx`,
      );
      setNotice("Combined payroll workbook exported with summary, incentives & fixed payouts, and penalties.");
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Unable to export combined payroll.");
    } finally {
      setExporting(false);
    }
  };

  const exportSingleMentorRow = async (line: CombinedLine) => {
    if (!preview || !line.mentorId) return;
    setExportingMentorKey(line.personKey);
    setNotice(null);
    try {
      const targetMonth = preview.month || month;
      const [year, num] = targetMonth.split("-").map(Number);
      const start = new Date(Date.UTC(year, num - 1, 1)).toISOString();
      const end = new Date(Date.UTC(year, num, 0, 23, 59, 59, 999)).toISOString();

      const [clsRes, planRes, initRes, penRes] = await Promise.all([
        fetch(
          `/api/classes?mentorId=${encodeURIComponent(line.mentorId)}&startDate=${encodeURIComponent(start)}&endDate=${encodeURIComponent(end)}`,
        ).then((r) => r.json()),
        fetch("/api/payroll/plans").then((r) => r.json()),
        fetch(
          `/api/payroll/initiatives?startDate=${encodeURIComponent(start)}&endDate=${encodeURIComponent(end)}&mentorId=${encodeURIComponent(line.mentorId)}`,
        ).then((r) => r.json()),
        fetch(
          `/api/penalties?mentorId=${encodeURIComponent(line.mentorId)}&month=${encodeURIComponent(targetMonth)}`,
        ).then((r) => r.json()),
      ]);

      await exportMentorPayrollWorkbook({
        fileName: `payout-${targetMonth}-${line.mentorCode || line.mentorId}.xlsx`,
        mentorName: line.personName,
        mentorId: line.mentorCode || line.mentorId,
        batchLabel: preview.payrollId || `Combined (${targetMonth})`,
        batchStatus: preview.status || "PREVIEW",
        month: targetMonth,
        startDate: start,
        endDate: end,
        classes: Array.isArray(clsRes?.classes) ? clsRes.classes : [],
        plans: Array.isArray(planRes?.plans) ? planRes.plans : Array.isArray(planRes) ? planRes : [],
        incentives: Array.isArray(initRes?.entries) ? initRes.entries : [],
        penalties: Array.isArray(penRes) ? penRes : [],
        excludedClassIds: mentorOverrides.excludedClassIds,
        classPayrollPlanOverrides: mentorOverrides.classPayrollPlanOverrides,
        sessionPayrollOverrides: mentorOverrides.sessionPayrollOverrides,
        classPayoutOverride: line.mentorTeachingPayout,
        totalNetOverride: line.netPayable,
        extraSummaryRows: line.linkedMentor
          ? [
              {
                Item: "Linked Employee Salary",
                Amount: Number(line.employeeSalary || 0),
                Notes: line.employeeCode || "Linked Employee",
              },
              {
                Item: "Linked Employee Bonus",
                Amount: Number(line.employeeBonus || 0),
                Notes: "",
              },
              {
                Item: "TDS Deducted",
                Amount: -Number(line.tdsAmount || 0),
                Notes: "",
              },
            ]
          : [],
      });
      setNotice(`Exported payout workbook for ${line.personName}.`);
    } catch (err) {
      setNotice(err instanceof Error ? err.message : "Unable to export mentor payout.");
    } finally {
      setExportingMentorKey(null);
    }
  };

  const reviewTable = preview && (
    <Card>
      <CardHeader
        title={`${monthName(preview.month)} payroll review`}
        subtitle="Linked mentor earnings are included once under the employee identity. Click Review on any row to inspect sessions or employee attendance & variables."
        action={
          <Button
            size="sm"
            variant="outline"
            isLoading={exporting}
            leftIcon={<Download className="h-3.5 w-3.5" />}
            onClick={() => void exportCombinedPayroll()}
          >
            Export payroll
          </Button>
        }
      />
      <CardContent>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[1120px] text-left text-sm">
            <thead className="border-b border-slate-200 bg-slate-50/70 text-[11px] uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3.5">Person</th>
                <th className="px-4 py-3.5">Employee ID</th>
                <th className="px-4 py-3.5">Mentor ID</th>
                <th className="px-4 py-3.5">Employee salary</th>
                <th className="px-4 py-3.5">Teaching payout</th>
                <th className="px-4 py-3.5">Bonus</th>
                <th className="px-4 py-3.5">Penalties</th>
                <th className="px-4 py-3.5">TDS</th>
                <th className="px-4 py-3.5">Net payable</th>
                <th className="px-4 py-3.5 text-right">Review</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {preview.lines.map((line) => (
                <tr key={line.personKey} className="hover:bg-slate-50/70 transition-colors">
                  <td className="px-4 py-3.5 font-semibold text-slate-900">
                    <div className="flex flex-wrap items-center gap-2">
                      <span>{line.personName}</span>
                      {line.linkedMentor && (
                        <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-[10px] font-semibold text-indigo-700">
                          Linked mentor
                        </span>
                      )}
                      {!line.mentorId && line.employeeId && (
                        <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[10px] font-medium text-slate-600">
                          Employee
                        </span>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs text-slate-600">
                    {line.employeeCode || "—"}
                  </td>
                  <td className="px-4 py-3.5 font-mono text-xs text-slate-600">
                    {line.mentorCode || "—"}
                  </td>
                  <td className="px-4 py-3.5 text-xs">
                    {formatCurrency(line.employeeSalary, "INR")}
                  </td>
                  <td className="px-4 py-3.5 text-xs">
                    {formatCurrency(line.mentorTeachingPayout, "INR")}
                  </td>
                  <td className="px-4 py-3.5 text-xs">
                    {formatCurrency(line.bonusAmount, "INR")}
                  </td>
                  <td className="px-4 py-3.5 text-xs text-rose-700">
                    -{formatCurrency(line.penaltyAmount, "INR")}
                  </td>
                  <td className="px-4 py-3.5 text-xs">
                    {formatCurrency(line.tdsAmount, "INR")}
                  </td>
                  <td className="px-4 py-3.5 font-bold text-emerald-700">
                    {formatCurrency(line.netPayable, "INR")}
                  </td>
                  <td className="px-4 py-3.5 text-right">
                    <div className="flex items-center justify-end gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        leftIcon={<Eye className="h-3.5 w-3.5" />}
                        onClick={() => setReviewingPersonKey(line.personKey)}
                      >
                        Review
                      </Button>

                      {line.mentorId && (
                        <Button
                          size="sm"
                          variant="outline"
                          isLoading={exportingMentorKey === line.personKey}
                          leftIcon={<Download className="h-3.5 w-3.5" />}
                          onClick={() => void exportSingleMentorRow(line)}
                        >
                          Export payout
                        </Button>
                      )}

                      {activeView === "approve" && (
                        <>
                          <Badge
                            variant={
                              line.reviewStatus === "APPROVED"
                                ? "success"
                                : line.reviewStatus === "CHANGES_REQUESTED"
                                  ? "warning"
                                  : "info"
                            }
                            size="sm"
                          >
                            {line.reviewStatus === "CHANGES_REQUESTED"
                              ? "Changes requested"
                              : line.reviewStatus || "Pending"}
                          </Badge>
                          {preview.status === "SUBMITTED" && line.reviewStatus !== "APPROVED" && (
                            <Button
                              size="sm"
                              variant="success"
                              isLoading={loading}
                              onClick={() => void reviewLine(preview, line, "APPROVE_LINE")}
                            >
                              <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                              Approve
                            </Button>
                          )}
                          {preview.status === "SUBMITTED" &&
                            line.reviewStatus !== "CHANGES_REQUESTED" && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => void reviewLine(preview, line, "SEND_BACK_LINE")}
                              >
                                Send back
                              </Button>
                            )}
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="mt-4 flex justify-end border-t border-slate-200 pt-4 text-sm font-bold text-slate-900">
          Total net payable: {formatCurrency(total, "INR")}
        </div>
      </CardContent>
    </Card>
  );

  return (
    <AppShell>
      <div className="space-y-6">
        <div>
          <p className="text-xs font-bold uppercase tracking-widest text-indigo-600">
            Finance & Payroll
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">Combined Payroll</h1>
          <p className="mt-1 text-sm text-slate-500">
            One payroll line per person, combining employee salary and mentor teaching payout without duplicate payment.
          </p>
        </div>

        {notice && (
          <div className="rounded-lg border border-indigo-200 bg-indigo-50 px-4 py-3 text-sm text-indigo-800">
            {notice}
          </div>
        )}

        {activeView === "cards" && (
          <div className="grid gap-5 lg:grid-cols-3">
            <button type="button" className="text-left" onClick={() => setActiveView("create")}>
              <Card>
                <CardHeader
                  title="Create payroll"
                  subtitle="Calculate and review a new monthly payroll."
                />
                <CardContent>
                  <p className="text-sm text-slate-500">
                    Select a month, calculate the combined payroll, and save or submit it.
                  </p>
                  <p className="mt-4 text-sm font-semibold text-indigo-600">
                    Open create payroll →
                  </p>
                </CardContent>
              </Card>
            </button>

            <button type="button" className="text-left" onClick={() => setActiveView("saved")}>
              <Card>
                <CardHeader title="Saved payroll" subtitle="Review and manage payroll drafts." />
                <CardContent>
                  <p className="text-2xl font-bold text-slate-900">{saved.length}</p>
                  <p className="text-sm text-slate-500">
                    saved draft{saved.length === 1 ? "" : "s"}
                  </p>
                  <p className="mt-4 text-sm font-semibold text-indigo-600">
                    Open saved payroll →
                  </p>
                </CardContent>
              </Card>
            </button>

            <button
              type="button"
              className="text-left"
              onClick={() => {
                setActiveView("approve");
                setPreview(approvals.find((batch) => batch.status === "SUBMITTED") || null);
              }}
            >
              <Card>
                <CardHeader
                  title="Approve payroll"
                  subtitle="Review payroll submitted for approval."
                />
                <CardContent>
                  <p className="text-2xl font-bold text-slate-900">
                    {approvals.filter((batch) => batch.status === "SUBMITTED").length}
                  </p>
                  <p className="text-sm text-slate-500">awaiting approval</p>
                  <p className="mt-4 text-sm font-semibold text-indigo-600">Open approvals →</p>
                </CardContent>
              </Card>
            </button>
          </div>
        )}

        {activeView !== "cards" && (
          <div className="flex items-center justify-between">
            <Button variant="ghost" onClick={backToCards}>
              ← Back to Combined Payroll
            </Button>
            <p className="text-sm text-slate-500">
              {activeView === "create"
                ? "Create payroll"
                : activeView === "saved"
                  ? "Saved payroll"
                  : "Approve payroll"}
            </p>
          </div>
        )}

        {activeView === "create" && (
          <div className="space-y-5">
            <Card>
              <CardHeader title="Create payroll" subtitle="Calculate the month before saving." />
              <CardContent className="space-y-4">
                <label className="block max-w-sm text-sm font-semibold text-slate-700">
                  Payroll month
                  <input
                    type="month"
                    value={month}
                    onChange={(event) => {
                      setMonth(event.target.value);
                      setPreview(null);
                      setEmployeeOverrides({});
                      setMentorOverrides(emptyMentorOverrides());
                    }}
                    className="mt-1 block w-full rounded-lg border border-slate-300 p-2 font-normal"
                  />
                </label>
                <Button
                  isLoading={loading}
                  disabled={!month}
                  leftIcon={<Calculator className="h-4 w-4" />}
                  onClick={() => void run("CALCULATE")}
                >
                  Calculate payroll
                </Button>
                {preview && (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-4 text-sm">
                    <span>
                      <strong>{monthName(preview.month)}</strong> · {preview.lines.length} people ·{" "}
                      {formatCurrency(total, "INR")} net payable
                    </span>
                    <span className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        isLoading={loading}
                        leftIcon={<Save className="h-3.5 w-3.5" />}
                        onClick={() => void run("SAVE", preview.month)}
                      >
                        Save draft
                      </Button>
                      <Button
                        size="sm"
                        isLoading={loading}
                        leftIcon={<Send className="h-3.5 w-3.5" />}
                        onClick={() => void run("SUBMIT", preview.month)}
                      >
                        Send approval
                      </Button>
                    </span>
                  </div>
                )}
              </CardContent>
            </Card>
            {reviewTable}
          </div>
        )}

        {activeView === "saved" && (
          <Card>
            <CardHeader
              title="Saved payroll"
              subtitle="Drafts can be reviewed, submitted, or deleted."
            />
            <CardContent className="space-y-3">
              {saved.length === 0 ? (
                <p className="text-sm text-slate-500">No saved combined payroll drafts.</p>
              ) : (
                saved.map((batch) => (
                  <div
                    key={batch.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-4"
                  >
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        {monthName(batch.month)}
                      </p>
                      <p className="text-xs text-slate-500">
                        {batch.payrollId} · {batch.lines.length} people
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setMonth(batch.month);
                          setPreview(batch);
                          setActiveView("create");
                        }}
                      >
                        <Eye className="mr-1 h-4 w-4" />
                        View
                      </Button>
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => void run("SUBMIT", batch.month)}
                      >
                        <Send className="mr-1 h-4 w-4" />
                        Send approval
                      </Button>
                      <Button size="sm" variant="ghost" onClick={() => void deleteDraft(batch)}>
                        <Trash2 className="mr-1 h-4 w-4 text-rose-600" />
                        Delete
                      </Button>
                    </div>
                  </div>
                ))
              )}
            </CardContent>
          </Card>
        )}

        {activeView === "approve" && (
          <Card>
            <CardHeader
              title="Approve payroll"
              subtitle="Review each person or approve the entire submitted payroll."
            />
            <CardContent className="space-y-3">
              {approvals.length === 0 ? (
                <p className="text-sm text-slate-500">No payrolls awaiting approval.</p>
              ) : (
                approvals.map((batch) => (
                  <div key={batch.id} className="rounded-lg border border-slate-200 p-4">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <p className="text-sm font-semibold text-slate-900">
                          {monthName(batch.month)}
                        </p>
                        <p className="text-xs text-slate-500">
                          {batch.payrollId} · {batch.lines.length} people
                        </p>
                      </div>
                      <Badge
                        variant={statusVariant(batch.status) as "success" | "warning" | "info"}
                        size="sm"
                      >
                        {batch.status}
                      </Badge>
                    </div>
                    <div className="mt-3 flex gap-2">
                      <Button
                        size="sm"
                        variant="outline"
                        onClick={() => {
                          setMonth(batch.month);
                          setPreview(batch);
                        }}
                      >
                        <Eye className="mr-1 h-3.5 w-3.5" />
                        View people
                      </Button>
                      {batch.status === "SUBMITTED" && (
                        <>
                          <Button
                            size="sm"
                            variant="success"
                            isLoading={loading}
                            onClick={() => void review(batch, "APPROVE")}
                          >
                            <CheckCircle2 className="mr-1 h-3.5 w-3.5" />
                            Approve all
                          </Button>
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => void review(batch, "SEND_BACK")}
                          >
                            Send back all
                          </Button>
                        </>
                      )}
                    </div>
                  </div>
                ))
              )}
              {preview && reviewTable}
            </CardContent>
          </Card>
        )}

        {/* Mentor or Linked Mentor Review Modal (Process Payroll Batch style + Linked Employee Payment box) */}
        <CombinedMentorReviewModal
          isOpen={Boolean(reviewingLine && reviewingLine.mentorId)}
          month={preview?.month || month}
          line={reviewingLine && reviewingLine.mentorId ? reviewingLine : null}
          employeeOverride={
            reviewingLine?.employeeId
              ? employeeOverrides[reviewingLine.employeeId]
              : undefined
          }
          mentorOverrides={mentorOverrides}
          readOnly={isReviewReadOnly}
          onClose={() => setReviewingPersonKey(null)}
          onUpdateMentorOverrides={setMentorOverrides}
          onRecalculate={handleMentorRecalculate}
        />

        {/* Employee-Only Review Modal (Employee Payroll Action style + Variables override section) */}
        <CombinedEmployeeReviewModal
          isOpen={Boolean(reviewingLine && !reviewingLine.mentorId && reviewingLine.employeeId)}
          month={preview?.month || month}
          line={
            reviewingLine && !reviewingLine.mentorId && reviewingLine.employeeId
              ? reviewingLine
              : null
          }
          override={
            reviewingLine?.employeeId
              ? employeeOverrides[reviewingLine.employeeId]
              : undefined
          }
          readOnly={isReviewReadOnly}
          onClose={() => setReviewingPersonKey(null)}
          onApplyAndRecalculate={handleApplyEmployeeOverride}
        />
      </div>
    </AppShell>
  );
}
