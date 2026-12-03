"use client";

import { Suspense, useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { Trash2 } from "lucide-react";
import { AppShell } from "../../../../components/layout/AppShell";
import {
  EmployeeEarningsEditor,
  type EmployeeCompensation,
} from "../../../../components/employee/EmployeeEarningsEditor";
import {
  Card,
  CardContent,
  CardHeader,
} from "../../../../components/ui/Card";
import { Button } from "../../../../components/ui/Button";
import { DeleteConfirmModal } from "../../../../components/ui/DeleteConfirmModal";

type Employee = EmployeeCompensation & {
  employeeCode: string;
  firstName: string;
  lastName: string;
  email: string;
  department?: string;
  jobTitle?: string;
  status: string;
};

function EmployeeProfileContent() {
  const { employeeId } = useParams<{ employeeId: string }>();
  const [employee, setEmployee] = useState<Employee | null>(null);
  const [tab, setTab] = useState("overview");
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    void fetch("/api/employees", { signal: controller.signal })
      .then(async (response) => {
        const payload = await response.json().catch(() => ({}));
        if (!response.ok) {
          throw new Error(payload.error || "Unable to load employee profile.");
        }
        const match = (payload.employees || []).find(
          (item: Employee) => item.id === employeeId,
        );
        if (!match) throw new Error("Employee record not found.");
        setEmployee(match);
      })
      .catch((loadError: unknown) => {
        if (loadError instanceof DOMException && loadError.name === "AbortError")
          return;
        setError(
          loadError instanceof Error
            ? loadError.message
            : "Unable to load employee profile.",
        );
      });
    return () => controller.abort();
  }, [employeeId]);

  if (error) {
    return (
      <AppShell>
        <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          {error}
        </div>
      </AppShell>
    );
  }
  if (!employee) {
    return (
      <AppShell>
        <p className="text-sm text-slate-500">Loading employee profile…</p>
      </AppShell>
    );
  }

  const updateCompensation = (compensation: EmployeeCompensation) => {
    setEmployee((current) =>
      current ? { ...current, ...compensation } : current,
    );
  };

  const deleteEmployee = async () => {
    if (!employee) return;
    setDeleting(true);
    try {
      const response = await fetch(
        `/api/employees?id=${encodeURIComponent(employee.id)}`,
        { method: "DELETE" },
      );
      const payload = await response.json().catch(() => ({}));
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || "Unable to delete employee.");
      }
      window.location.assign("/employee/records");
    } catch (deleteError) {
      setError(
        deleteError instanceof Error
          ? deleteError.message
          : "Unable to delete employee.",
      );
      setDeleting(false);
      setShowDeleteConfirmation(false);
    }
  };

  return (
    <AppShell>
      <div className="space-y-5">
        <div>
          <h1 className="text-2xl font-bold">
            {employee.firstName} {employee.lastName}
          </h1>
          <p className="text-sm text-slate-500">
            {employee.employeeCode} · {employee.email}
          </p>
        </div>
        <div className="flex gap-2 overflow-x-auto border-b">
          {["overview", "attendance", "earnings", "payslips", "user"].map(
            (item) => (
              <button
                key={item}
                onClick={() => setTab(item)}
                className={`whitespace-nowrap px-3 py-2 text-sm capitalize ${
                  tab === item
                    ? "border-b-2 border-indigo-600 font-semibold"
                    : "text-slate-600"
                }`}
              >
                {item}
              </button>
            ),
          )}
        </div>
        <Card>
          <CardHeader title={tab[0].toUpperCase() + tab.slice(1)} />
          <CardContent>
            {tab === "overview" && (
              <div className="space-y-4">
                <div className="grid gap-2 text-sm">
                  <p>Department: {employee.department || "—"}</p>
                  <p>Job title: {employee.jobTitle || "—"}</p>
                  <p>Status: {employee.status}</p>
                </div>
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
                  <p className="font-semibold text-rose-900">Danger zone</p>
                  <p className="mt-1 text-sm text-rose-800">
                    Archive this employee. All attendance, leave, and payroll
                    history will remain available.
                  </p>
                  <Button
                    className="mt-3"
                    size="sm"
                    variant="danger"
                    leftIcon={<Trash2 className="h-4 w-4" />}
                    onClick={() => setShowDeleteConfirmation(true)}
                  >
                    Archive employee
                  </Button>
                </div>
              </div>
            )}
            {tab === "attendance" && (
              <p className="text-sm text-slate-600">
                Attendance records and missed-attendance reports for this
                employee.
              </p>
            )}
            {tab === "earnings" && (
              <EmployeeEarningsEditor
                key={employee.id}
                employee={employee}
                onSaved={updateCompensation}
              />
            )}
            {tab === "payslips" && (
              <p className="text-sm text-slate-600">
                No payslips are available yet.
              </p>
            )}
            {tab === "user" && (
              <p className="text-sm text-slate-600">
                Platform-login status and account actions are available through
                the Employee Records profile.
              </p>
            )}
          </CardContent>
        </Card>
        {employee && (
          <DeleteConfirmModal
            isOpen={showDeleteConfirmation}
            title="Archive employee record"
            recordName={`${employee.firstName} ${employee.lastName} (${employee.employeeCode})`}
            recordType="employee"
            confirmLabel="Archive employee"
            isDeleting={deleting}
            onConfirm={() => void deleteEmployee()}
            onClose={() => setShowDeleteConfirmation(false)}
          />
        )}
      </div>
    </AppShell>
  );
}

export default function EmployeeProfile() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <p className="text-sm text-slate-500">Loading employee profile…</p>
        </AppShell>
      }
    >
      <EmployeeProfileContent />
    </Suspense>
  );
}
