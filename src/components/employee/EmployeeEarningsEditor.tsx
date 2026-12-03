"use client";

import { useState } from "react";
import { IndianRupee, Pencil, Percent, ShieldCheck } from "lucide-react";
import { formatCurrency } from "../../lib/utils/formatters";
import { Button } from "../ui/Button";

export type EmployeeCompensation = {
  id: string;
  fixedPay: number;
  variablePay: number;
  tdsEnabled: boolean;
  tdsPercent: number | null;
};

type Props = {
  employee: EmployeeCompensation;
  onSaved?: (employee: EmployeeCompensation) => void;
};

const inputClass =
  "mt-1.5 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 outline-none transition focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100";

export function EmployeeEarningsEditor({ employee, onSaved }: Props) {
  const [isEditing, setEditing] = useState(false);
  const [isSaving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fixedPay, setFixedPay] = useState(String(employee.fixedPay || 0));
  const [variablePay, setVariablePay] = useState(
    String(employee.variablePay || 0),
  );
  const [tdsEnabled, setTdsEnabled] = useState(employee.tdsEnabled);
  const [tdsPercent, setTdsPercent] = useState(
    employee.tdsPercent === null ? "" : String(employee.tdsPercent),
  );

  const cancel = () => {
    setFixedPay(String(employee.fixedPay || 0));
    setVariablePay(String(employee.variablePay || 0));
    setTdsEnabled(employee.tdsEnabled);
    setTdsPercent(
      employee.tdsPercent === null ? "" : String(employee.tdsPercent),
    );
    setError(null);
    setEditing(false);
  };

  const save = async () => {
    if (!fixedPay.trim()) {
      setError("Enter the fixed salary.");
      return;
    }
    if (!variablePay.trim()) {
      setError("Enter the variable salary or use 0.");
      return;
    }
    if (tdsEnabled && !tdsPercent.trim()) {
      setError("Enter the TDS percentage.");
      return;
    }
    const fixedAmount = Number(fixedPay);
    const variableAmount = Number(variablePay);
    const tdsRate = Number(tdsPercent);
    if (!Number.isFinite(fixedAmount) || fixedAmount < 0) {
      setError("Fixed salary must be a valid non-negative amount.");
      return;
    }
    if (!Number.isFinite(variableAmount) || variableAmount < 0) {
      setError("Variable salary must be a valid non-negative amount.");
      return;
    }
    if (tdsEnabled && (!Number.isFinite(tdsRate) || tdsRate < 0 || tdsRate > 100)) {
      setError("TDS percentage must be between 0 and 100.");
      return;
    }

    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/employees", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: employee.id,
          fixedPay: fixedAmount,
          variablePay: variableAmount,
          tdsEnabled,
          tdsPercent: tdsEnabled ? tdsRate : null,
        }),
      });
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || "Unable to update earnings settings.");
      }
      onSaved?.({
        id: payload.employee.id,
        fixedPay: Number(payload.employee.fixedPay),
        variablePay: Number(payload.employee.variablePay),
        tdsEnabled: Boolean(payload.employee.tdsEnabled),
        tdsPercent:
          payload.employee.tdsPercent === null
            ? null
            : Number(payload.employee.tdsPercent),
      });
      setEditing(false);
    } catch (saveError) {
      setError(
        saveError instanceof Error
          ? saveError.message
          : "Unable to update earnings settings.",
      );
    } finally {
      setSaving(false);
    }
  };

  if (isEditing) {
    return (
      <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-4">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Edit earnings settings
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            These values are used by Employee Payroll. Mentor session earnings
            remain separate.
          </p>
        </div>
        {error && (
          <div className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700">
            {error}
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="text-xs font-semibold text-slate-700">
            Fixed monthly salary
            <input
              className={inputClass}
              type="number"
              min="0"
              step="0.01"
              value={fixedPay}
              onChange={(event) => setFixedPay(event.target.value)}
            />
          </label>
          <label className="text-xs font-semibold text-slate-700">
            Variable monthly salary
            <input
              className={inputClass}
              type="number"
              min="0"
              step="0.01"
              value={variablePay}
              onChange={(event) => setVariablePay(event.target.value)}
            />
          </label>
        </div>
        <div className="rounded-lg border border-slate-200 bg-slate-50 p-3">
          <label className="flex cursor-pointer items-center justify-between gap-3 text-xs font-semibold text-slate-700">
            <span>
              <span className="block">TDS applicable</span>
              <span className="mt-0.5 block font-normal text-slate-500">
                Deduct TDS while calculating this employee’s salary.
              </span>
            </span>
            <input
              type="checkbox"
              checked={tdsEnabled}
              onChange={(event) => {
                setTdsEnabled(event.target.checked);
                if (!event.target.checked) setTdsPercent("");
              }}
              className="h-4 w-4 accent-indigo-600"
            />
          </label>
          {tdsEnabled && (
            <label className="mt-3 block text-xs font-semibold text-slate-700">
              TDS percentage
              <input
                className={inputClass}
                type="number"
                min="0"
                max="100"
                step="0.01"
                value={tdsPercent}
                onChange={(event) => setTdsPercent(event.target.value)}
                placeholder="10"
              />
            </label>
          )}
        </div>
        <div className="flex justify-end gap-2 border-t border-slate-100 pt-4">
          <Button variant="outline" onClick={cancel} disabled={isSaving}>
            Cancel
          </Button>
          <Button onClick={() => void save()} isLoading={isSaving}>
            Save earnings
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-sm font-semibold text-slate-900">
            Salary configuration
          </h3>
          <p className="mt-1 text-xs text-slate-500">
            Used for employee payroll calculations.
          </p>
        </div>
        <Button
          size="sm"
          variant="outline"
          leftIcon={<Pencil className="h-3.5 w-3.5" />}
          onClick={() => setEditing(true)}
        >
          Edit
        </Button>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-center gap-2 text-slate-500">
            <IndianRupee className="h-4 w-4" />
            <span className="text-xs font-medium">Fixed monthly salary</span>
          </div>
          <p className="mt-2 text-lg font-bold text-slate-900">
            {formatCurrency(employee.fixedPay, "INR")}
          </p>
        </div>
        <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-center gap-2 text-slate-500">
            <Percent className="h-4 w-4" />
            <span className="text-xs font-medium">Variable monthly salary</span>
          </div>
          <p className="mt-2 text-lg font-bold text-slate-900">
            {formatCurrency(employee.variablePay, "INR")}
          </p>
        </div>
      </div>
      <div
        className={`rounded-xl border p-4 ${
          employee.tdsEnabled
            ? "border-emerald-200 bg-emerald-50"
            : "border-slate-200 bg-slate-50"
        }`}
      >
        <div className="flex items-center gap-2">
          <ShieldCheck
            className={`h-4 w-4 ${employee.tdsEnabled ? "text-emerald-700" : "text-slate-400"}`}
          />
          <p className="text-xs font-semibold text-slate-900">
            TDS {employee.tdsEnabled ? "applicable" : "not applicable"}
          </p>
        </div>
        {employee.tdsEnabled && (
          <p className="mt-2 text-lg font-bold text-emerald-800">
            {employee.tdsPercent || 0}%
          </p>
        )}
      </div>
      <p className="rounded-lg border border-indigo-100 bg-indigo-50 px-3 py-2 text-xs text-indigo-800">
        If this employee is also a mentor, their teaching-session payout is
        calculated separately and added through mentor payroll.
      </p>
    </div>
  );
}
