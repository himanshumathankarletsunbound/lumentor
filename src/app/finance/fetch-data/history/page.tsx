'use client';

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ArrowLeft, RefreshCw } from "lucide-react";
import { AppShell } from "../../../../components/layout/AppShell";
import { Alert } from "../../../../components/ui/Alert";
import { Button } from "../../../../components/ui/Button";
import { Card, CardContent, CardHeader } from "../../../../components/ui/Card";
import { FetchHistoryTable } from "../../../../components/classcard/FetchHistoryTable";
import {
  FetchHistoryPagination,
  FetchHistoryRecord,
} from "../../../../lib/classcard/fetch-history";

export default function AllFetchHistoryPage() {
  const [history, setHistory] = useState<FetchHistoryRecord[]>([]);
  const [pagination, setPagination] = useState<FetchHistoryPagination>({ page: 1, pageSize: 20, total: 0, totalPages: 1 });
  const [kind, setKind] = useState<"all" | "events" | "attendance">("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const loadHistory = useCallback(async (page = 1, selectedKind = kind) => {
    setLoading(true);
    setError("");
    try {
      const query = new URLSearchParams({ mode: "fetch-history", page: String(page), pageSize: "20" });
      if (selectedKind !== "all") query.set("kind", selectedKind);
      const response = await fetch(`/api/classcard/integration?${query.toString()}`);
      const payload = await response.json();
      if (!response.ok || !payload.success) throw new Error(payload.error || "Unable to load fetch history.");
      setHistory(payload.history || []);
      setPagination(payload.pagination || { page, pageSize: 20, total: 0, totalPages: 1 });
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load fetch history.");
    } finally {
      setLoading(false);
    }
  }, [kind]);

  useEffect(() => {
    const timer = window.setTimeout(() => void loadHistory(1, kind), 0);
    return () => window.clearTimeout(timer);
  }, [kind, loadHistory]);

  return (
    <AppShell>
      <div className="space-y-5">
        <div>
          <Link href="/finance/fetch-data" className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-indigo-700">
            <ArrowLeft className="h-3.5 w-3.5" /> Back to Fetch Data
          </Link>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">All fetch history</h1>
          <p className="mt-1 text-sm text-slate-500">Review every retained Classcard event and attendance fetch run.</p>
        </div>

        {error && <Alert type="error" title="Unable to load fetch history" message={error} />}
        <Card>
          <CardHeader
            title="Classcard fetch runs"
            subtitle={`${pagination.total.toLocaleString()} retained fetch run${pagination.total === 1 ? "" : "s"}`}
            action={
              <div className="flex items-center gap-2">
                <select
                  value={kind}
                  onChange={(event) => setKind(event.target.value as typeof kind)}
                  className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs text-slate-700 outline-none focus:border-indigo-400 focus:ring-2 focus:ring-indigo-100"
                >
                  <option value="all">All fetch types</option>
                  <option value="events">Events</option>
                  <option value="attendance">Attendance</option>
                </select>
                <Button variant="outline" size="sm" isLoading={loading} leftIcon={<RefreshCw className="h-4 w-4" />} onClick={() => void loadHistory(pagination.page, kind)}>
                  Refresh
                </Button>
              </div>
            }
          />
          <CardContent className="p-0">
            {loading && !history.length ? (
              <p className="px-6 py-12 text-center text-sm text-slate-500">Loading fetch history…</p>
            ) : (
              <FetchHistoryTable history={history} emptyMessage="No fetch runs match this filter." />
            )}
          </CardContent>
          {pagination.totalPages > 1 && (
            <div className="flex items-center justify-between border-t border-slate-100 bg-slate-50/70 px-6 py-3">
              <p className="text-xs text-slate-500">Page {pagination.page} of {pagination.totalPages}</p>
              <div className="flex gap-2">
                <Button variant="outline" size="sm" disabled={loading || pagination.page <= 1} onClick={() => void loadHistory(pagination.page - 1)}>Previous</Button>
                <Button variant="outline" size="sm" disabled={loading || pagination.page >= pagination.totalPages} onClick={() => void loadHistory(pagination.page + 1)}>Next</Button>
              </div>
            </div>
          )}
        </Card>
      </div>
    </AppShell>
  );
}
