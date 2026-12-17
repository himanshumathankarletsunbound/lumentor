"use client";

import { useEffect, useState } from "react";
import { Modal } from "../ui/Modal";
import { Button } from "../ui/Button";
import { Card, CardContent, CardHeader } from "../ui/Card";
import { Badge } from "../ui/Badge";
import { formatCurrency } from "../../lib/utils/formatters";
import { calculateEmployeePayrollLine } from "../../lib/payroll/employee-calculation";

export type CombinedEmployeeLine = {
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
  bonusAmount: number;
  penaltyAmount: number;
  tdsEnabled?: boolean;
  tdsPercent?: number;
  tdsAmount: number;
  grossPayable: number;
  netPayable: number;
  daysWorked?: number;
  totalWorkingDays?: number;
  halfDays?: number;
  leaveDays?: number;
};

export type EmployeeOverrideValues = {
  variablePercent: number;
  variableAmount: number;
  bonusAmount: number;
};

interface CombinedEmployeeReviewModalProps {
  isOpen: boolean;
  month: string;
  line: CombinedEmployeeLine | null;
  override?: EmployeeOverrideValues;
  readOnly?: boolean;
  onClose: () => void;
  onApplyAndRecalculate: (
    employeeId: string,
    override: EmployeeOverrideValues,
    closeAfter?: boolean,
  ) => Promise<void>;
}

export function CombinedEmployeeReviewModal({
  isOpen,
  month,
  line,
  override,
  readOnly = false,
  onClose,
  onApplyAndRecalculate,
}: CombinedEmployeeReviewModalProps) {
  const [attendanceDays, setAttendanceDays] = useState<Record<string, string>>({});
  const [attendanceOriginalDays, setAttendanceOriginalDays] = useState<Record<string, string>>({});
  const [attendanceLoading, setAttendanceLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [variablePercent, setVariablePercent] = useState("0");
  const [variableAmount, setVariableAmount] = useState("0");
  const [bonusAmount, setBonusAmount] = useState("0");
  const [bonusDraft, setBonusDraft] = useState("");

  useEffect(() => {
    if (!isOpen || !line?.employeeId || !month) return;
    setError(null);
    setBonusDraft("");
    setVariablePercent(String(override?.variablePercent ?? line.variablePercent ?? 0));
    setVariableAmount(String(override?.variableAmount ?? line.variableAmount ?? line.baseVariableAmount ?? 0));
    setBonusAmount(String(override?.bonusAmount ?? line.employeeBonus ?? line.bonusAmount ?? 0));

    let cancelled = false;
    setAttendanceLoading(true);
    void fetch(
      `/api/employee-attendance?employeeId=${encodeURIComponent(line.employeeId)}&month=${encodeURIComponent(month)}`,
    )
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok || !payload.success) {
          throw new Error(payload.error || "Unable to load employee attendance.");
        }
        if (cancelled) return;
        const days = Object.fromEntries(
          (payload.attendance || []).map((item: { date: string; status: string }) => [
            item.date.slice(0, 10),
            item.status,
          ]),
        );
        setAttendanceDays(days);
        setAttendanceOriginalDays(days);
      })
      .catch((err: unknown) => {
        if (!cancelled) {
          setError(err instanceof Error ? err.message : "Unable to load employee attendance.");
        }
      })
      .finally(() => {
        if (!cancelled) setAttendanceLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [isOpen, line?.employeeId, month]);

  if (!isOpen || !line || !line.employeeId) return null;

  const totalWorkingDays =
    line.totalWorkingDays ||
    new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();
  const statuses = Object.values(attendanceDays);
  const presentCount = statuses.filter((s) => s === "PRESENT").length;
  const halfDayCount = statuses.filter((s) => s === "HALF_DAY").length;
  const absentCount = statuses.filter((s) => s === "ABSENT").length;
  const creditedDays =
    statuses.length > 0 ? presentCount + halfDayCount * 0.5 : line.daysWorked || 0;

  const parsedVarPercent = Math.min(999.99, Math.max(0, Number(variablePercent || 0)));
  const parsedVarAmount = Math.max(0, Number(variableAmount || 0));
  const parsedBonus = Math.max(0, Number(bonusAmount || 0));
  const fixedSalary = Number(line.fixedSalary ?? line.employeeSalary ?? 0);

  const preview = calculateEmployeePayrollLine({
    fixedSalary,
    variableAmount: parsedVarAmount,
    variablePercent: parsedVarPercent,
    additionalDeduction: 0,
    bonusAmount: parsedBonus,
    daysWorked: creditedDays,
    totalWorkingDays,
    tdsEnabled: Boolean(line.tdsEnabled),
    tdsPercent: Number(line.tdsPercent || 0),
  });

  const persistAttendanceChanges = async () => {
    if (!line.employeeId) return;
    const changed = Object.entries(attendanceDays).filter(
      ([date, status]) => attendanceOriginalDays[date] !== status,
    );
    for (const [date, status] of changed) {
      const response = await fetch("/api/employee-attendance", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ employeeId: line.employeeId, date, status }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || "Unable to save attendance.");
      }
    }
    setAttendanceOriginalDays(attendanceDays);
  };

  const handleAction = async (closeAfter: boolean) => {
    if (!line.employeeId) return;
    setSaving(true);
    setError(null);
    try {
      await persistAttendanceChanges();
      await onApplyAndRecalculate(
        line.employeeId,
        {
          variablePercent: parsedVarPercent,
          variableAmount: parsedVarAmount,
          bonusAmount: parsedBonus,
        },
        closeAfter,
      );
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Unable to update employee payroll.");
    } finally {
      setSaving(false);
    }
  };

  const givenPercent = Number(line.variablePercent ?? 0);
  const baseVariable = Number(line.baseVariableAmount ?? line.variableAmount ?? 0);

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      maxWidth="4xl"
      title={`${line.personName} — employee payroll review`}
      subtitle={`${month} · ${line.employeeCode || "Employee"} · live attendance, variables, and bonus review`}
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <p className="text-sm font-semibold text-slate-900">
            Total payable: {formatCurrency(preview.totalPayable, "INR")}
          </p>
          <div className="flex gap-2">
            {!readOnly && (
              <>
                <Button
                  variant="outline"
                  isLoading={saving}
                  onClick={() => void handleAction(false)}
                >
                  Recalculate
                </Button>
                <Button
                  variant="danger"
                  disabled={saving}
                  onClick={() => {
                    setAttendanceDays(attendanceOriginalDays);
                    onClose();
                  }}
                >
                  Discard
                </Button>
                <Button
                  variant="primary"
                  isLoading={saving}
                  onClick={() => void handleAction(true)}
                >
                  Save
                </Button>
              </>
            )}
            {readOnly && (
              <Button variant="outline" onClick={onClose}>
                Close
              </Button>
            )}
          </div>
        </div>
      }
    >
      {error && (
        <div className="mb-3 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-xs text-rose-800">
          {error}
        </div>
      )}
      {attendanceLoading ? (
        <p className="p-4 text-sm text-slate-500">Loading attendance…</p>
      ) : (
        <div className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-4">
            {[
              ["Working days", creditedDays, "Attendance credited"],
              ["Half days", halfDayCount, "Paid at 50%"],
              ["Leave / absent", absentCount, "Attendance needs review"],
              ["Total payable", formatCurrency(preview.totalPayable, "INR"), "After bonus and TDS"],
            ].map(([label, value, caption]) => (
              <div key={String(label)} className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                <p className="text-xs text-slate-500">{label}</p>
                <p className="mt-1 text-xl font-bold text-slate-900">{value}</p>
                <p className="text-xs text-slate-500">{caption}</p>
              </div>
            ))}
          </div>

          <div className="grid gap-5 lg:grid-cols-[minmax(0,1.5fr)_minmax(280px,1fr)]">
            {/* Left: Attendance Calendar */}
            <div className="rounded-xl border border-slate-200 p-3">
              <div className="grid grid-cols-7 gap-2 text-center text-[10px] font-semibold uppercase tracking-wide text-slate-500">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((day) => (
                  <div key={day} className="py-2">
                    {day}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-2">
                {Array.from({
                  length: new Date(
                    Number(month.slice(0, 4)),
                    Number(month.slice(5, 7)) - 1,
                    1,
                  ).getDay(),
                }).map((_, index) => (
                  <div key={`empty-${index}`} />
                ))}
                {Array.from(
                  {
                    length: new Date(
                      Number(month.slice(0, 4)),
                      Number(month.slice(5, 7)),
                      0,
                    ).getDate(),
                  },
                  (_, index) => {
                    const day = index + 1;
                    const date = `${month}-${String(day).padStart(2, "0")}`;
                    const status = attendanceDays[date] || "UNMARKED";
                    const tone =
                      status === "PRESENT"
                        ? "border-emerald-200 bg-emerald-50"
                        : status === "HALF_DAY"
                          ? "border-amber-200 bg-amber-50"
                          : status === "ABSENT"
                            ? "border-rose-200 bg-rose-50"
                            : "border-slate-200 bg-slate-50";
                    return (
                      <div key={date} className={`min-h-[82px] rounded-lg border p-2 ${tone}`}>
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-slate-700">{day}</span>
                          <span className="text-[10px] text-slate-400">
                            {status === "PRESENT" ? "1" : status === "HALF_DAY" ? "0.5" : "0"}
                          </span>
                        </div>
                        <select
                          aria-label={`Attendance for ${date}`}
                          disabled={readOnly}
                          className="mt-3 w-full rounded border border-white/80 bg-white/80 p-1 text-[10px] disabled:opacity-60"
                          value={status}
                          onChange={(event) =>
                            setAttendanceDays((current) => ({
                              ...current,
                              [date]: event.target.value,
                            }))
                          }
                        >
                          <option value="UNMARKED">Unmarked</option>
                          <option value="PRESENT">Present</option>
                          <option value="ABSENT">Absent</option>
                          <option value="HALF_DAY">Half day</option>
                        </select>
                      </div>
                    );
                  },
                )}
              </div>
              <div className="mt-3 flex flex-wrap gap-3 text-[11px] text-slate-500">
                <span>
                  <i className="mr-1 inline-block h-2 w-2 rounded-full bg-emerald-500" />
                  Present
                </span>
                <span>
                  <i className="mr-1 inline-block h-2 w-2 rounded-full bg-amber-500" />
                  Half day
                </span>
                <span>
                  <i className="mr-1 inline-block h-2 w-2 rounded-full bg-rose-500" />
                  Absent
                </span>
                <span>
                  <i className="mr-1 inline-block h-2 w-2 rounded-full bg-slate-400" />
                  Unmarked
                </span>
              </div>
            </div>

            {/* Right: Variables, Bonus, Payroll Details */}
            <div className="space-y-4">
              <Card>
                <CardHeader
                  title="Variables"
                  subtitle="View given variable % or override for this payroll"
                />
                <CardContent className="space-y-3 text-xs">
                  <div className="flex items-center justify-between rounded-lg bg-slate-50 p-2.5">
                    <span className="text-slate-600">Given variable %</span>
                    <Badge variant="info" size="sm">
                      {givenPercent}%
                    </Badge>
                  </div>
                  <div className="flex items-center justify-between rounded-lg bg-slate-50 p-2.5">
                    <span className="text-slate-600">Variable base</span>
                    <strong>{formatCurrency(baseVariable, "INR")}</strong>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="block font-semibold text-slate-700">
                      Override Variable %
                      <input
                        type="number"
                        min="0"
                        max="999.99"
                        step="0.01"
                        disabled={readOnly}
                        value={variablePercent}
                        onChange={(e) => setVariablePercent(e.target.value)}
                        className="mt-1 w-full rounded border border-slate-300 p-2 font-normal disabled:bg-slate-100"
                      />
                    </label>
                    <label className="block font-semibold text-slate-700">
                      Variable Base (INR)
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        disabled={readOnly}
                        value={variableAmount}
                        onChange={(e) => setVariableAmount(e.target.value)}
                        className="mt-1 w-full rounded border border-slate-300 p-2 font-normal disabled:bg-slate-100"
                      />
                    </label>
                  </div>

                  <div className="flex items-center justify-between border-t border-slate-100 pt-2">
                    <span className="font-semibold text-slate-700">Variable earned</span>
                    <strong className="text-emerald-700">
                      +{formatCurrency(preview.variablePay, "INR")}
                    </strong>
                  </div>
                </CardContent>
              </Card>

              <Card>
                <CardHeader title="Employee bonus" subtitle="Employee-only earning" />
                <CardContent>
                  <label className="block text-xs font-semibold text-slate-700">
                    Enter bonus amount
                    <div className="mt-1.5 flex gap-2">
                      <input
                        type="number"
                        min="0"
                        step="0.01"
                        disabled={readOnly}
                        className="min-w-0 flex-1 rounded border border-slate-300 p-2 disabled:bg-slate-100"
                        value={bonusDraft}
                        onChange={(event) => setBonusDraft(event.target.value)}
                        placeholder="0.00"
                      />
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={readOnly}
                        onClick={() => {
                          const amount = Math.max(0, Number(bonusDraft || 0));
                          if (!amount) return;
                          setBonusAmount(String(parsedBonus + amount));
                          setBonusDraft("");
                        }}
                      >
                        Add
                      </Button>
                    </div>
                  </label>
                  <p className="mt-2 text-xs text-slate-500">
                    Added bonus: <strong>{formatCurrency(parsedBonus, "INR")}</strong>.
                  </p>
                </CardContent>
              </Card>

              <Card>
                <CardHeader title="Payroll details" />
                <CardContent className="space-y-2 text-xs">
                  <p>
                    Fixed salary (base): <strong>{formatCurrency(fixedSalary, "INR")}</strong>
                  </p>
                  <p>
                    Prorated fixed: <strong>{formatCurrency(preview.proratedFixedSalary, "INR")}</strong>
                  </p>
                  <p>
                    Variable earned: <strong>{formatCurrency(preview.variablePay, "INR")}</strong>
                  </p>
                  <p>
                    TDS:{" "}
                    <strong>
                      {line.tdsEnabled
                        ? `${line.tdsPercent || 0}% · ${formatCurrency(preview.tdsAmount, "INR")}`
                        : "Not applicable"}
                    </strong>
                  </p>
                </CardContent>
              </Card>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
}
