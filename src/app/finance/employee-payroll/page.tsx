"use client";

import { useEffect, useMemo, useState } from "react";
import {
  Calculator,
  CalendarDays,
  CheckCircle2,
  ClipboardCheck,
  Eye,
  RefreshCw,
  RotateCcw,
  Save,
  Send,
  ShieldCheck,
  X,
} from "lucide-react";
import { AppShell } from "../../../components/layout/AppShell";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import { Card, CardContent, CardHeader } from "../../../components/ui/Card";
import { Modal } from "../../../components/ui/Modal";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../../../components/ui/Table";
import { formatCurrency } from "../../../lib/utils/formatters";
import { calculateEmployeePayrollLine } from "../../../lib/payroll/employee-calculation";

type PayrollInput = {
  variablePercent: string;
  variableAmount: string;
  bonusAmount: string;
};

type PayrollLine = {
  id?: string;
  employeeId: string;
  employee: {
    employeeCode: string;
    firstName: string;
    lastName: string;
    tdsEnabled: boolean;
    tdsPercent: number | null;
    user?: { mentorId: string | null } | null;
  };
  daysWorked: number;
  totalWorkingDays: number;
  leaveDays: number;
  halfDays: number;
  fixedSalary: number;
  variablePercent: number;
  variableAmount: number;
  additionalPayment: number;
  bonusAmount: number;
  variablePay: number;
  tdsPercent: number | null;
  tdsAmount: number;
  totalPayable: number;
  mentorPayout?: number;
};

type PayrollBatch = {
  id: string;
  payrollId: string;
  month: string;
  status: string;
  employeeCount?: number;
  totalAmount?: number;
  mentorPayoutTotal?: number;
  submittedAt?: string | null;
  approvedAt?: string | null;
  reviewNote?: string | null;
  reviewedAt?: string | null;
  createdAt?: string;
  updatedAt?: string;
  lines: PayrollLine[];
};

type WorkArea = "payroll" | "saved" | "approval";

const emptyInput = (): PayrollInput => ({
  variablePercent: "0",
  variableAmount: "0",
  bonusAmount: "0",
});

function monthLabel(month: string): string {
  if (!/^\d{4}-\d{2}$/.test(month)) return month;
  const [year, monthNumber] = month.split("-").map(Number);
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(Date.UTC(year, monthNumber - 1, 1)));
}

function statusBadge(status: string) {
  const variant =
    status === "APPROVED" || status === "LOCKED" || status === "PAID"
      ? "success"
      : status === "SUBMITTED"
        ? "warning"
        : status === "DRAFT"
          ? "info"
          : "neutral";
  return (
    <Badge variant={variant} size="sm" dot>
      {status.replaceAll("_", " ")}
    </Badge>
  );
}

export default function EmployeePayrollPage() {
  const [activeArea, setActiveArea] = useState<WorkArea>("payroll");
  const [month, setMonth] = useState("");
  const [batch, setBatch] = useState<PayrollBatch | null>(null);
  const [isPreview, setIsPreview] = useState(false);
  const [inputs, setInputs] = useState<Record<string, PayrollInput>>({});
  const [history, setHistory] = useState<PayrollBatch[]>([]);
  const [selectedBatch, setSelectedBatch] = useState<PayrollBatch | null>(null);
  const [reviewNote, setReviewNote] = useState("");
  const [loading, setLoading] = useState(false);
  const [reviewing, setReviewing] = useState(false);
  const [notice, setNotice] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [attendanceEmployee, setAttendanceEmployee] = useState<PayrollLine | null>(null);
  const [attendanceDays, setAttendanceDays] = useState<Record<string, string>>({});
  const [attendanceOriginalDays, setAttendanceOriginalDays] = useState<Record<string, string>>({});
  const [attendanceLoading, setAttendanceLoading] = useState(false);

  const loadHistory = async () => {
    const response = await fetch("/api/employee-payroll");
    const payload = await response.json().catch(() => ({}));
    if (!response.ok || !payload.success) {
      throw new Error(payload.error || "Unable to load employee payrolls.");
    }
    setHistory(payload.batches || []);
  };

  useEffect(() => {
    const timer = window.setTimeout(
      () =>
        void loadHistory().catch((error: unknown) =>
          setNotice({
            type: "error",
            message:
              error instanceof Error
                ? error.message
                : "Unable to load employee payrolls.",
          }),
        ),
      0,
    );
    return () => window.clearTimeout(timer);
  }, []);

  const savedBatches = useMemo(
    () => history.filter((item) => item.status === "DRAFT"),
    [history],
  );
  const approvalBatches = useMemo(
    () =>
      history.filter((item) =>
        ["SUBMITTED", "APPROVED", "LOCKED", "PAID"].includes(item.status),
      ),
    [history],
  );
  const pendingApprovals = approvalBatches.filter(
    (item) => item.status === "SUBMITTED",
  ).length;

  const updateInput = (
    employeeId: string,
    field: keyof PayrollInput,
    value: string,
  ) => {
    setInputs((current) => ({
      ...current,
      [employeeId]: {
        ...(current[employeeId] || emptyInput()),
        [field]: value,
      },
    }));
  };

  const linePreview = (line: PayrollLine) => {
    const input = inputs[line.employeeId] || {
      variablePercent: String(line.variablePercent || 0),
      variableAmount: String(line.variableAmount || 0),
      bonusAmount: String(line.bonusAmount || 0),
    };
    const variablePercent = Math.min(
      999.99,
      Math.max(0, Number(input.variablePercent || 0)),
    );
    const variableAmount = Math.max(0, Number(input.variableAmount || 0));
    const bonusAmount = Math.max(0, Number(input.bonusAmount || 0));
    return calculateEmployeePayrollLine({
      fixedSalary: line.fixedSalary,
      variableAmount,
      variablePercent,
      additionalDeduction: 0,
      bonusAmount,
      daysWorked: line.daysWorked,
      totalWorkingDays: line.totalWorkingDays,
      tdsEnabled: line.employee.tdsEnabled,
      tdsPercent: Number(line.employee.tdsPercent || 0),
    });
  };

  const attendancePreview = (line: PayrollLine) => {
    const statuses = Object.values(attendanceDays);
    const creditedDays = statuses.filter((status) => status === "PRESENT").length +
      statuses.filter((status) => status === "HALF_DAY").length * 0.5;
    const input = inputs[line.employeeId] || emptyInput();
    return calculateEmployeePayrollLine({
      fixedSalary: line.fixedSalary,
      variableAmount: Math.max(0, Number(input.variableAmount || 0)),
      variablePercent: Math.min(999.99, Math.max(0, Number(input.variablePercent || 0))),
      additionalDeduction: 0,
      bonusAmount: Math.max(0, Number(input.bonusAmount || 0)),
      daysWorked: creditedDays,
      totalWorkingDays: line.totalWorkingDays,
      tdsEnabled: line.employee.tdsEnabled,
      tdsPercent: Number(line.employee.tdsPercent || 0),
    });
  };

  const openAttendanceCalendar = async (line: PayrollLine) => {
    setAttendanceEmployee(line);
    setAttendanceLoading(true);
    try {
      const response = await fetch(
        `/api/employee-attendance?employeeId=${encodeURIComponent(line.employeeId)}&month=${encodeURIComponent(month)}`,
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || "Unable to load attendance.");
      }
      const days = Object.fromEntries(
          (payload.attendance || []).map((item: { date: string; status: string }) => [
            item.date.slice(0, 10),
            item.status,
          ]),
        );
      setAttendanceDays(days);
      setAttendanceOriginalDays(days);
    } catch (error) {
      setNotice({
        type: "error",
        message: error instanceof Error ? error.message : "Unable to load attendance.",
      });
      setAttendanceEmployee(null);
    } finally {
      setAttendanceLoading(false);
    }
  };

  const updateAttendanceStatus = (date: string, status: string) => {
    setAttendanceDays((current) => ({ ...current, [date]: status }));
  };

  const persistAttendanceReview = async () => {
    if (!attendanceEmployee) return;
    const dates = Object.entries(attendanceDays).filter(
      ([date, status]) => attendanceOriginalDays[date] !== status,
    );
    for (const [date, status] of dates) {
      const response = await fetch("/api/employee-attendance", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeId: attendanceEmployee.employeeId, date, status }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || "Unable to save attendance.");
      }
    }
    setAttendanceOriginalDays(attendanceDays);
  };

  const recalculateAttendanceReview = async () => {
    try {
      await persistAttendanceReview();
      await calculate();
      setNotice({ type: "success", message: "Employee attendance and payroll recalculated." });
    } catch (error) {
      setNotice({ type: "error", message: error instanceof Error ? error.message : "Unable to recalculate payroll." });
    }
  };

  const saveAttendanceReview = async () => {
    try {
      await persistAttendanceReview();
      setAttendanceEmployee(null);
      setNotice({ type: "success", message: "Employee attendance changes saved." });
    } catch (error) {
      setNotice({ type: "error", message: error instanceof Error ? error.message : "Unable to save attendance." });
    }
  };

  const previewTotal = batch
    ? batch.lines.reduce(
        (sum, line) => sum + linePreview(line).totalPayable,
        0,
      )
    : 0;

  const calculate = async (persist = false, submit = false) => {
    if (!month) return;
    setLoading(true);
    setNotice(null);
    try {
      const response = await fetch("/api/employee-payroll", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ month, lines: inputs, persist, submit }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(payload.error || "Unable to calculate employee payroll.");
      }
      setBatch(payload);
      setIsPreview(!persist);
      setInputs(
        Object.fromEntries(
          (payload.lines || []).map((line: PayrollLine) => [
            line.employeeId,
            {
              variablePercent: String(line.variablePercent || 0),
              variableAmount: String(line.variableAmount || 0),
              bonusAmount: String(line.bonusAmount || 0),
            },
          ]),
        ),
      );
      if (persist) {
        await loadHistory();
        setNotice({
          type: "success",
          message: submit
            ? "Employee payroll sent for approval."
            : "Employee payroll draft saved.",
        });
        if (submit) setActiveArea("approval");
      }
    } catch (error) {
      setNotice({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Unable to calculate employee payroll.",
      });
    } finally {
      setLoading(false);
    }
  };

  const openDraft = (saved: PayrollBatch) => {
    setMonth(saved.month);
    setBatch(saved);
    setIsPreview(false);
    setInputs(
      Object.fromEntries(
        saved.lines.map((line) => [
          line.employeeId,
          {
            variablePercent: String(line.variablePercent || 0),
            variableAmount: String(line.variableAmount || 0),
            bonusAmount: String(line.bonusAmount || 0),
          },
        ]),
      ),
    );
    setActiveArea("payroll");
  };

  const openReview = (item: PayrollBatch) => {
    setSelectedBatch(item);
    setReviewNote(item.reviewNote || "");
  };

  const review = async (action: "APPROVE" | "SEND_BACK") => {
    if (!selectedBatch) return;
    setReviewing(true);
    setNotice(null);
    try {
      const response = await fetch("/api/employee-payroll", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: selectedBatch.id,
          action,
          note: reviewNote,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || "Unable to review employee payroll.");
      }
      await loadHistory();
      setSelectedBatch(null);
      setReviewNote("");
      setNotice({
        type: "success",
        message:
          action === "APPROVE"
            ? "Employee payroll approved and published."
            : "Employee payroll sent back to Review & Saved Payroll.",
      });
      if (action === "SEND_BACK") setActiveArea("saved");
    } catch (error) {
      setNotice({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Unable to review employee payroll.",
      });
    } finally {
      setReviewing(false);
    }
  };

  const areas: Array<{
    id: WorkArea;
    title: string;
    description: string;
    count: string;
    icon: typeof Calculator;
  }> = [
    {
      id: "payroll",
      title: "Payroll",
      description: "Calculate employee salary for a month.",
      count: batch ? formatCurrency(previewTotal, "INR") : "Start payroll",
      icon: Calculator,
    },
    {
      id: "saved",
      title: "Review & Saved Payroll",
      description: "Open drafts and returned payrolls.",
      count: `${savedBatches.length} saved`,
      icon: ClipboardCheck,
    },
    {
      id: "approval",
      title: "Approval",
      description: "Review submitted and approved payrolls.",
      count: `${pendingApprovals} awaiting approval`,
      icon: ShieldCheck,
    },
  ];

  return (
    <AppShell>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">
            Employee Payroll
          </h1>
          <p className="mt-1 text-sm text-slate-500">
            Calculate, save, review, and approve monthly employee salary.
          </p>
        </div>

        <div className="grid gap-4 md:grid-cols-3">
          {areas.map((area) => {
            const Icon = area.icon;
            const active = activeArea === area.id;
            return (
              <button
                key={area.id}
                type="button"
                onClick={() => setActiveArea(area.id)}
                className={`rounded-xl border p-5 text-left shadow-xs transition ${
                  active
                    ? "border-indigo-500 bg-indigo-50 ring-2 ring-indigo-100"
                    : "border-slate-200 bg-white hover:border-indigo-300 hover:shadow-md"
                }`}
              >
                <div className="flex items-start justify-between gap-3">
                  <span
                    className={`rounded-lg p-2 ${active ? "bg-indigo-600 text-white" : "bg-slate-100 text-slate-600"}`}
                  >
                    <Icon className="h-5 w-5" />
                  </span>
                  {area.id === "approval" && pendingApprovals > 0 && (
                    <Badge variant="warning" size="sm">
                      {pendingApprovals} pending
                    </Badge>
                  )}
                </div>
                <h2 className="mt-4 font-semibold text-slate-900">
                  {area.title}
                </h2>
                <p className="mt-1 text-xs text-slate-500">
                  {area.description}
                </p>
                <p className="mt-3 text-sm font-semibold text-indigo-700">
                  {area.count}
                </p>
              </button>
            );
          })}
        </div>

        {notice && (
          <div
            className={`flex items-center justify-between rounded-xl border px-4 py-3 text-sm ${
              notice.type === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                : "border-red-200 bg-red-50 text-red-700"
            }`}
          >
            <span>{notice.message}</span>
            <button type="button" onClick={() => setNotice(null)}>
              <X className="h-4 w-4" />
            </button>
          </div>
        )}

        {activeArea === "payroll" && (
          <>
            <Card>
              <CardHeader
                title="1. Select payroll month"
                subtitle="Uses recorded working days, fixed salary, variable earnings, deductions, and employee TDS settings. Mentor teaching payout is displayed separately."
              />
              <CardContent className="flex flex-wrap items-end gap-3">
                <label className="text-sm font-semibold text-slate-700">
                  Month
                  <input
                    className="mt-1 block rounded-lg border border-slate-300 p-2 font-normal"
                    type="month"
                    value={month}
                    onChange={(event) => {
                      setMonth(event.target.value);
                      setBatch(null);
                      setIsPreview(false);
                      setInputs({});
                    }}
                  />
                </label>
                <Button
                  disabled={!month}
                  isLoading={loading}
                  leftIcon={<Calculator className="h-4 w-4" />}
                  onClick={() => void calculate()}
                >
                  Calculate payroll
                </Button>
              </CardContent>
            </Card>

            {batch && (
              <Card>
                <CardHeader
                  title="2. Attendance and payroll adjustments"
                  subtitle={`${batch.payrollId || "Payroll preview"} · ${monthLabel(month)} · ${isPreview ? "Preview—not saved" : batch.status}`}
                />
                <CardContent className="space-y-4">
                  <div className="overflow-x-auto">
                    <Table>
                      <TableHeader>
                        <TableRow>
                          <TableHead>Employee ID</TableHead>
                          <TableHead>Name</TableHead>
                          <TableHead>Working days</TableHead>
                          <TableHead>Leaves</TableHead>
                          <TableHead>Fixed salary</TableHead>
                          <TableHead>Variable % (100% = 1× base)</TableHead>
                          <TableHead>Variable base</TableHead>
                          <TableHead>Variable earned</TableHead>
                          <TableHead>TDS</TableHead>
                          <TableHead>Employment salary</TableHead>
                          <TableHead>Approved mentor payout</TableHead>
                          <TableHead>Actions</TableHead>
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {batch.lines.map((line) => {
                          const preview = linePreview(line);
                          const input = inputs[line.employeeId] || emptyInput();
                          return (
                            <TableRow key={line.employeeId}>
                              <TableCell className="font-mono text-xs">
                                {line.employee.employeeCode}
                              </TableCell>
                              <TableCell className="font-medium">
                                {line.employee.firstName} {line.employee.lastName}
                              </TableCell>
                              <TableCell>
                                {line.daysWorked}/{line.totalWorkingDays}
                              </TableCell>
                              <TableCell>{line.leaveDays}</TableCell>
                              <TableCell>
                                {formatCurrency(line.fixedSalary, "INR")}
                              </TableCell>
                              <TableCell>
                                <input
                                  aria-label={`Variable percentage for ${line.employee.firstName}`}
                                  className="w-20 rounded border border-slate-300 p-1.5 text-right"
                                  type="number"
                                  min="0"
                                  max="999.99"
                                  step="0.01"
                                  value={input.variablePercent}
                                  onChange={(event) =>
                                    updateInput(
                                      line.employeeId,
                                      "variablePercent",
                                      event.target.value,
                                    )
                                  }
                                />
                              </TableCell>
                              <TableCell className="font-medium text-emerald-700">
                                +{formatCurrency(preview.variablePay, "INR")}
                              </TableCell>
                              <TableCell>
                                <input
                                  aria-label={`Variable amount for ${line.employee.firstName}`}
                                  className="w-24 rounded border border-slate-300 p-1.5 text-right"
                                  type="number"
                                  min="0"
                                  value={input.variableAmount}
                                  onChange={(event) =>
                                    updateInput(
                                      line.employeeId,
                                      "variableAmount",
                                      event.target.value,
                                    )
                                  }
                                />
                              </TableCell>
                              <TableCell>
                                {line.employee.tdsEnabled
                                  ? `${line.employee.tdsPercent || 0}% · ${formatCurrency(preview.tdsAmount, "INR")}`
                                  : "Not applicable"}
                              </TableCell>
                              <TableCell className="font-semibold text-emerald-700">
                                {formatCurrency(preview.totalPayable, "INR")}
                              </TableCell>
                              <TableCell>
                                {line.mentorPayout
                                  ? formatCurrency(line.mentorPayout, "INR")
                                  : "—"}
                              </TableCell>
                              <TableCell>
                                <Button
                                  size="sm"
                                  variant="outline"
                                  leftIcon={<CalendarDays className="h-3.5 w-3.5" />}
                                  onClick={() => void openAttendanceCalendar(line)}
                                >
                                  View attendance
                                </Button>
                              </TableCell>
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>
                  <Card>
                    <CardHeader
                      title="Employee bonuses"
                      subtitle="Add a bonus for an employee. Bonuses are included in the calculation and apply only to employee payroll."
                    />
                    <CardContent className="overflow-x-auto">
                      <Table>
                        <TableHeader>
                          <TableRow>
                            <TableHead>Employee ID</TableHead>
                            <TableHead>Employee</TableHead>
                            <TableHead>Bonus amount</TableHead>
                          </TableRow>
                        </TableHeader>
                        <TableBody>
                          {batch.lines.map((line) => {
                            const input = inputs[line.employeeId] || emptyInput();
                            return (
                              <TableRow key={`bonus-${line.employeeId}`}>
                                <TableCell className="font-mono text-xs">{line.employee.employeeCode}</TableCell>
                                <TableCell>{line.employee.firstName} {line.employee.lastName}</TableCell>
                                <TableCell>
                                  <input
                                    aria-label={`Bonus amount for ${line.employee.firstName}`}
                                    className="w-32 rounded border border-slate-300 p-1.5 text-right"
                                    type="number"
                                    min="0"
                                    step="0.01"
                                    value={input.bonusAmount}
                                    onChange={(event) => updateInput(line.employeeId, "bonusAmount", event.target.value)}
                                  />
                                </TableCell>
                              </TableRow>
                            );
                          })}
                        </TableBody>
                      </Table>
                    </CardContent>
                  </Card>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-4">
                    <div>
                      <p className="text-xs text-slate-500">
                        Employment payroll total
                      </p>
                      <p className="text-xl font-bold text-slate-900">
                        {formatCurrency(previewTotal, "INR")}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <Button
                        variant="outline"
                        isLoading={loading}
                        leftIcon={<RefreshCw className="h-4 w-4" />}
                        onClick={() => void calculate()}
                      >
                        Recalculate
                      </Button>
                      {isPreview ? (
                        <Button
                          isLoading={loading}
                          leftIcon={<Save className="h-4 w-4" />}
                          onClick={() => void calculate(true)}
                        >
                          Save draft
                        </Button>
                      ) : batch.status === "DRAFT" ? (
                        <Button
                          isLoading={loading}
                          leftIcon={<Send className="h-4 w-4" />}
                          onClick={() => void calculate(true, true)}
                        >
                          Send for approval
                        </Button>
                      ) : null}
                    </div>
                  </div>
                </CardContent>
              </Card>
            )}
          </>
        )}

        {activeArea === "saved" && (
          <Card>
            <CardHeader
              title="Review & Saved Payroll"
              subtitle="Drafts and payrolls returned for changes remain editable here."
            />
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Payroll ID</TableHead>
                    <TableHead>Month</TableHead>
                    <TableHead>Employees</TableHead>
                    <TableHead>Total amount</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Review note</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {savedBatches.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-mono text-xs">
                        {item.payrollId}
                      </TableCell>
                      <TableCell>{monthLabel(item.month)}</TableCell>
                      <TableCell>{item.employeeCount || item.lines.length}</TableCell>
                      <TableCell className="font-semibold">
                        {formatCurrency(item.totalAmount || 0, "INR")}
                      </TableCell>
                      <TableCell>{statusBadge(item.status)}</TableCell>
                      <TableCell className="max-w-xs text-xs text-slate-600">
                        {item.reviewNote || "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          onClick={() => openDraft(item)}
                        >
                          Open payroll
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                  {!savedBatches.length && (
                    <TableRow>
                      <TableCell
                        colSpan={7}
                        className="py-12 text-center text-sm text-slate-500"
                      >
                        No saved or returned employee payrolls.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        {activeArea === "approval" && (
          <Card>
            <CardHeader
              title="Employee payroll approval"
              subtitle="Submitted payrolls appear here for administrator review. Approved payroll remains visible as history."
            />
            <CardContent className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Payroll ID</TableHead>
                    <TableHead>Month</TableHead>
                    <TableHead>Total amount</TableHead>
                    <TableHead>Employees</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Submitted / approved</TableHead>
                    <TableHead className="text-right">Action</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {approvalBatches.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-mono text-xs">
                        {item.payrollId}
                      </TableCell>
                      <TableCell>{monthLabel(item.month)}</TableCell>
                      <TableCell className="font-semibold">
                        {formatCurrency(item.totalAmount || 0, "INR")}
                      </TableCell>
                      <TableCell>{item.employeeCount || item.lines.length}</TableCell>
                      <TableCell>{statusBadge(item.status)}</TableCell>
                      <TableCell className="text-xs text-slate-500">
                        {item.approvedAt
                          ? new Date(item.approvedAt).toLocaleString("en-IN")
                          : item.submittedAt
                            ? new Date(item.submittedAt).toLocaleString("en-IN")
                            : "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <Button
                          size="sm"
                          variant="outline"
                          leftIcon={<Eye className="h-3.5 w-3.5" />}
                          onClick={() => openReview(item)}
                        >
                          View
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                  {!approvalBatches.length && (
                    <TableRow>
                      <TableCell
                        colSpan={7}
                        className="py-12 text-center text-sm text-slate-500"
                      >
                        No employee payroll has been sent for approval yet.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            </CardContent>
          </Card>
        )}

        <Modal
          isOpen={Boolean(selectedBatch)}
          onClose={() => !reviewing && setSelectedBatch(null)}
          maxWidth="4xl"
          title={
            selectedBatch
              ? `${selectedBatch.payrollId} · ${monthLabel(selectedBatch.month)}`
              : "Employee payroll review"
          }
          subtitle="Review every employee line before approving or sending the payroll back for changes."
        >
          {selectedBatch && (
            <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="min-w-0 space-y-4">
                <div className="grid gap-3 sm:grid-cols-3">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">Employment payroll</p>
                    <p className="mt-1 text-lg font-bold">
                      {formatCurrency(selectedBatch.totalAmount || 0, "INR")}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">Employees</p>
                    <p className="mt-1 text-lg font-bold">
                      {selectedBatch.employeeCount || selectedBatch.lines.length}
                    </p>
                  </div>
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
                    <p className="text-xs text-slate-500">Mentor payout shown</p>
                    <p className="mt-1 text-lg font-bold">
                      {formatCurrency(
                        selectedBatch.mentorPayoutTotal || 0,
                        "INR",
                      )}
                    </p>
                  </div>
                </div>
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Employee ID</TableHead>
                        <TableHead>Mentor ID</TableHead>
                        <TableHead>Name</TableHead>
                        <TableHead>Working days</TableHead>
                        <TableHead>Leaves</TableHead>
                        <TableHead>Fixed salary</TableHead>
                        <TableHead>Variable</TableHead>
                        <TableHead>TDS</TableHead>
                        <TableHead>Total payable</TableHead>
                        <TableHead>Mentor payout</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {selectedBatch.lines.map((line) => (
                        <TableRow key={line.employeeId}>
                          <TableCell className="font-mono text-xs">
                            {line.employee.employeeCode}
                          </TableCell>
                          <TableCell className="font-mono text-xs">
                            {line.employee.user?.mentorId || "—"}
                          </TableCell>
                          <TableCell className="font-medium">
                            {line.employee.firstName} {line.employee.lastName}
                          </TableCell>
                          <TableCell>
                            {line.daysWorked}/{line.totalWorkingDays}
                          </TableCell>
                          <TableCell>{line.leaveDays}</TableCell>
                          <TableCell>
                            {formatCurrency(line.fixedSalary, "INR")}
                          </TableCell>
                          <TableCell>
                            {line.variablePercent}% ×{" "}
                            {formatCurrency(line.variableAmount, "INR")} ={" "}
                            {formatCurrency(line.variablePay, "INR")}
                          </TableCell>
                          <TableCell>
                            {line.tdsPercent === null
                              ? "Not applicable"
                              : `${line.tdsPercent}% · ${formatCurrency(line.tdsAmount, "INR")}`}
                          </TableCell>
                          <TableCell className="font-semibold">
                            {formatCurrency(line.totalPayable, "INR")}
                          </TableCell>
                          <TableCell>
                            {line.mentorPayout
                              ? formatCurrency(line.mentorPayout, "INR")
                              : "—"}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              </div>

              <aside className="h-fit rounded-xl border border-slate-200 bg-slate-50 p-4 lg:sticky lg:top-0">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-semibold text-slate-900">
                      Approval decision
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {selectedBatch.payrollId}
                    </p>
                  </div>
                  {statusBadge(selectedBatch.status)}
                </div>
                <label className="mt-4 block text-xs font-semibold text-slate-700">
                  Review note
                  <textarea
                    className="mt-1.5 min-h-32 w-full resize-y rounded-lg border border-slate-300 bg-white p-3 text-sm font-normal outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100"
                    value={reviewNote}
                    disabled={selectedBatch.status !== "SUBMITTED" || reviewing}
                    onChange={(event) => setReviewNote(event.target.value)}
                    placeholder="Add approval notes or explain the changes required…"
                  />
                </label>
                {selectedBatch.reviewedAt && (
                  <p className="mt-2 text-xs text-slate-500">
                    Last reviewed {new Date(selectedBatch.reviewedAt).toLocaleString("en-IN")}
                  </p>
                )}
                <div className="mt-5 space-y-2 border-t border-slate-200 pt-4">
                  {selectedBatch.status === "SUBMITTED" && (
                    <>
                      <Button
                        className="w-full"
                        variant="outline"
                        isLoading={reviewing}
                        disabled={!reviewNote.trim()}
                        leftIcon={<RotateCcw className="h-4 w-4" />}
                        onClick={() => void review("SEND_BACK")}
                      >
                        Send back for change
                      </Button>
                      <Button
                        className="w-full"
                        variant="success"
                        isLoading={reviewing}
                        leftIcon={<CheckCircle2 className="h-4 w-4" />}
                        onClick={() => void review("APPROVE")}
                      >
                        Approve payroll
                      </Button>
                    </>
                  )}
                  <Button
                    className="w-full"
                    variant="ghost"
                    disabled={reviewing}
                    onClick={() => setSelectedBatch(null)}
                  >
                    Cancel
                  </Button>
                </div>
              </aside>
            </div>
          )}
        </Modal>
        <Modal
          isOpen={Boolean(attendanceEmployee)}
          onClose={() => {
            setAttendanceDays(attendanceOriginalDays);
            setAttendanceEmployee(null);
          }}
          maxWidth="4xl"
          title={attendanceEmployee ? `${attendanceEmployee.employee.firstName} ${attendanceEmployee.employee.lastName} — payroll review` : "Payroll review"}
          subtitle={`${monthLabel(month)} · live review before the employee payroll is saved`}
          footer={
            <div className="flex w-full items-center justify-between gap-3">
              <p className="text-sm font-semibold text-slate-900">
                Total payable: {attendanceEmployee ? formatCurrency(attendancePreview(attendanceEmployee).totalPayable, "INR") : "—"}
              </p>
              <div className="flex gap-2">
                <Button variant="outline" isLoading={loading} onClick={() => void recalculateAttendanceReview()}>Recalculate</Button>
                <Button variant="danger" onClick={() => { setAttendanceDays(attendanceOriginalDays); setAttendanceEmployee(null); }}>Discard</Button>
                <Button variant="primary" isLoading={attendanceLoading} onClick={() => void saveAttendanceReview()}>Save</Button>
              </div>
            </div>
          }
        >
          {attendanceLoading ? (
            <p className="p-4 text-sm text-slate-500">Loading attendance…</p>
          ) : attendanceEmployee ? (
            <div className="space-y-4">
              <div className="grid gap-3 sm:grid-cols-4">
                {[
                  ["Working days", Object.values(attendanceDays).filter((status) => status === "PRESENT").length + Object.values(attendanceDays).filter((status) => status === "HALF_DAY").length * 0.5, "Attendance credited"],
                  ["Half days", Object.values(attendanceDays).filter((status) => status === "HALF_DAY").length, "Paid at 50%"],
                  ["Leave / absent", Object.values(attendanceDays).filter((status) => status === "ABSENT").length, "Attendance needs review"],
                  ["Total payable", formatCurrency(attendancePreview(attendanceEmployee).totalPayable, "INR"), "After bonus and TDS"],
                ].map(([label, value, caption]) => (
                  <div key={label} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs text-slate-500">{label}</p>
                    <p className="mt-1 text-xl font-bold text-slate-900">{value}</p>
                    <p className="text-xs text-slate-500">{caption}</p>
                  </div>
                ))}
              </div>
              <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(260px,1fr)]">
                <div className="overflow-x-auto rounded-xl border border-slate-200">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                      <tr><th className="px-4 py-3">Date</th><th className="px-4 py-3">Attendance</th><th className="px-4 py-3">Credit</th><th className="px-4 py-3">Action</th></tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {Array.from({ length: new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate() }, (_, index) => {
                        const day = index + 1;
                        const date = `${month}-${String(day).padStart(2, "0")}`;
                        const status = attendanceDays[date] || "UNMARKED";
                        return <tr key={date}>
                          <td className="px-4 py-3 font-medium text-slate-700">{new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { day: "2-digit", month: "short" })}</td>
                          <td className="px-4 py-3"><span className={`rounded-full px-2 py-1 text-[11px] font-semibold ${status === "PRESENT" ? "bg-emerald-50 text-emerald-700" : status === "HALF_DAY" ? "bg-amber-50 text-amber-700" : status === "ABSENT" ? "bg-rose-50 text-rose-700" : "bg-slate-100 text-slate-600"}`}>{status === "HALF_DAY" ? "Half day" : status === "PRESENT" ? "Present" : status === "ABSENT" ? "Absent" : "Unmarked"}</span></td>
                          <td className="px-4 py-3">{status === "PRESENT" ? "1 day" : status === "HALF_DAY" ? "0.5 day" : "0 days"}</td>
                          <td className="px-4 py-3"><select className="rounded border border-slate-300 p-1.5" value={status} onChange={(event) => updateAttendanceStatus(date, event.target.value)}><option value="UNMARKED">Unmarked</option><option value="PRESENT">Present</option><option value="ABSENT">Absent</option><option value="HALF_DAY">Half day</option></select></td>
                        </tr>;
                      })}
                    </tbody>
                  </table>
                </div>
                <div className="space-y-4">
                  <Card>
                    <CardHeader title="Employee bonus" subtitle="Employee-only earning" />
                    <CardContent>
                      <label className="block text-xs font-semibold text-slate-700">Bonus amount
                        <input type="number" min="0" step="0.01" className="mt-1.5 w-full rounded border border-slate-300 p-2" value={(inputs[attendanceEmployee.employeeId] || emptyInput()).bonusAmount} onChange={(event) => updateInput(attendanceEmployee.employeeId, "bonusAmount", event.target.value)} />
                      </label>
                      <p className="mt-2 text-xs text-slate-500">This bonus is added to the employee payroll calculation only.</p>
                    </CardContent>
                  </Card>
                  <Card>
                    <CardHeader title="Payroll details" />
                    <CardContent className="space-y-2 text-xs"><p>Fixed salary: <strong>{formatCurrency(attendanceEmployee.fixedSalary, "INR")}</strong></p><p>Variable earned: <strong>{formatCurrency(attendancePreview(attendanceEmployee).variablePay, "INR")}</strong></p><p>TDS: <strong>{attendanceEmployee.employee.tdsEnabled ? `${attendanceEmployee.employee.tdsPercent || 0}%` : "Not applicable"}</strong></p></CardContent>
                  </Card>
                </div>
              </div>
            </div>
          ) : null}
        </Modal>
      </div>
    </AppShell>
  );
}
