'use client';

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft, Download, RefreshCw } from "lucide-react";
import { AppShell } from "../layout/AppShell";
import { Alert } from "../ui/Alert";
import { Badge } from "../ui/Badge";
import { Button } from "../ui/Button";
import { Card, CardContent, CardHeader } from "../ui/Card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/Table";
import {
  FetchHistoryRecord,
  MentorFetchOutcome,
  fetchHistoryKind,
  mentorOutcomes,
} from "../../lib/classcard/fetch-history";

function valueOrDash(value: unknown) {
  return typeof value === "number" && Number.isFinite(value) ? value.toLocaleString() : "—";
}

function durationLabel(value?: number) {
  if (typeof value !== "number") return "—";
  if (value < 1000) return `${value} ms`;
  return `${(value / 1000).toFixed(1)} s`;
}

function MentorOutcomeTable({
  outcomes,
  kind,
}: {
  outcomes: MentorFetchOutcome[];
  kind: "events" | "attendance";
}) {
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Mentor</TableHead>
          <TableHead>Classcard ID</TableHead>
          <TableHead>Status</TableHead>
          <TableHead>Duration</TableHead>
          {kind === "events" ? (
            <>
              <TableHead>Fetched</TableHead>
              <TableHead>Unique</TableHead>
              <TableHead>Duplicates</TableHead>
              <TableHead>Saved</TableHead>
              <TableHead>Sessions created</TableHead>
              <TableHead>Mapping issues</TableHead>
            </>
          ) : (
            <>
              <TableHead>Records</TableHead>
              <TableHead>Mapped</TableHead>
              <TableHead>Unmatched events</TableHead>
              <TableHead>Unmatched students</TableHead>
            </>
          )}
          <TableHead>Error details</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {outcomes.map((outcome, index) => {
          const succeeded = outcome.status === "SUCCESS";
          return (
            <TableRow key={`${outcome.mentorId || outcome.classcardId || "mentor"}-${index}`} className={succeeded ? undefined : "bg-rose-50/40"}>
              <TableCell className="min-w-44">
                <p className="font-semibold text-slate-800">{outcome.mentorName || "Unknown mentor"}</p>
                <p className="text-[11px] text-slate-500">{outcome.mentorId || "No internal ID"}</p>
              </TableCell>
              <TableCell className="whitespace-nowrap text-xs">{outcome.classcardId || "—"}</TableCell>
              <TableCell>
                <Badge size="sm" variant={succeeded ? "success" : "danger"}>
                  {succeeded ? "Successful" : "Failed"}
                </Badge>
              </TableCell>
              <TableCell className="whitespace-nowrap text-xs">{durationLabel(outcome.durationMs)}</TableCell>
              {kind === "events" ? (
                <>
                  <TableCell>{valueOrDash(outcome.fetched ?? outcome.events)}</TableCell>
                  <TableCell>{valueOrDash(outcome.uniqueEvents)}</TableCell>
                  <TableCell>{valueOrDash(outcome.duplicatesIgnored)}</TableCell>
                  <TableCell>{valueOrDash(outcome.saved)}</TableCell>
                  <TableCell>{valueOrDash(outcome.materialized)}</TableCell>
                  <TableCell className="whitespace-nowrap text-xs">
                    {outcome.missingSubject === undefined && outcome.unmappedMentor === undefined
                      ? "—"
                      : `${outcome.missingSubject || 0} subjects · ${outcome.unmappedMentor || 0} mentors`}
                  </TableCell>
                </>
              ) : (
                <>
                  <TableCell>{valueOrDash(outcome.fetched)}</TableCell>
                  <TableCell>{valueOrDash(outcome.mapped)}</TableCell>
                  <TableCell>{valueOrDash(outcome.unmatchedEvents)}</TableCell>
                  <TableCell>{valueOrDash(outcome.unmatchedStudents)}</TableCell>
                </>
              )}
              <TableCell className="min-w-72 text-xs">
                {outcome.error ? (
                  <span className="font-medium text-rose-700">{outcome.error}</span>
                ) : (
                  <span className="text-slate-400">No error</span>
                )}
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

export function FetchHistoryDetail({ historyId }: { historyId: string }) {
  const [record, setRecord] = useState<FetchHistoryRecord | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch(`/api/classcard/integration?mode=fetch-history&historyId=${encodeURIComponent(historyId)}`);
      const payload = await response.json();
      if (!response.ok || !payload.success) throw new Error(payload.error || "Unable to load fetch history.");
      setRecord(payload.history);
    } catch (loadError) {
      setError(loadError instanceof Error ? loadError.message : "Unable to load fetch history.");
    } finally {
      setLoading(false);
    }
  }, [historyId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const outcomes = useMemo(() => record ? mentorOutcomes(record) : [], [record]);
  const kind = record ? fetchHistoryKind(record) : "events";
  const details = record?.details || {};

  return (
    <AppShell>
      <div className="space-y-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <Link href="/finance/fetch-data/history" className="mb-2 inline-flex items-center gap-1 text-xs font-medium text-slate-500 hover:text-indigo-700">
              <ArrowLeft className="h-3.5 w-3.5" /> All fetch history
            </Link>
            <h1 className="text-2xl font-bold tracking-tight text-slate-900">Fetch run details</h1>
            <p className="mt-1 text-sm text-slate-500">
              Complete mentor-level outcome and error log for this Classcard fetch.
            </p>
          </div>
          <div className="flex gap-2">
            <Button variant="outline" size="sm" isLoading={loading} leftIcon={<RefreshCw className="h-4 w-4" />} onClick={() => void load()}>
              Refresh
            </Button>
            {record && (
              <a
                href={`/api/classcard/integration?mode=fetch-history&historyId=${encodeURIComponent(record.id)}&download=1`}
                className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-600 px-2.5 py-1.5 text-xs font-medium text-white shadow-sm transition hover:bg-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 focus-visible:ring-offset-2"
              >
                <Download className="h-4 w-4" /> Download entire log
              </a>
            )}
          </div>
        </div>

        {error && <Alert type="error" title="Unable to load fetch run" message={error} />}
        {loading && !record ? (
          <Card><CardContent className="py-12 text-center text-sm text-slate-500">Loading fetch details…</CardContent></Card>
        ) : record ? (
          <>
            <Card>
              <CardHeader
                title={kind === "events" ? "Events fetch summary" : "Attendance fetch summary"}
                subtitle={`${String(details.start || "—")} to ${String(details.end || "—")} · completed ${new Date(record.createdAt).toLocaleString()}`}
                action={<Badge variant={Number(details.mentorsFailed || 0) ? "warning" : "success"}>{Number(details.mentorsFailed || 0) ? "Completed with failures" : "Completed"}</Badge>}
              />
              <CardContent>
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                    <p className="text-xs font-medium text-slate-500">Mentors processed</p>
                    <p className="mt-1 text-2xl font-bold text-slate-900">{String(details.mentorsProcessed || outcomes.length || 0)}</p>
                  </div>
                  <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                    <p className="text-xs font-medium text-emerald-700">Successful mentors</p>
                    <p className="mt-1 text-2xl font-bold text-emerald-950">{String(details.mentorsSucceeded || 0)}</p>
                  </div>
                  <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
                    <p className="text-xs font-medium text-rose-700">Failed mentors</p>
                    <p className="mt-1 text-2xl font-bold text-rose-950">{String(details.mentorsFailed || 0)}</p>
                  </div>
                  <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-4">
                    <p className="text-xs font-medium text-indigo-700">{kind === "events" ? "Unique events" : "Attendance mapped"}</p>
                    <p className="mt-1 text-2xl font-bold text-indigo-950">{String(kind === "events" ? details.uniqueEvents || 0 : details.mapped || 0)}</p>
                    <p className="mt-1 text-[11px] text-indigo-600">
                      {kind === "events"
                        ? `${String(details.duplicateEventsIgnored || 0)} duplicates ignored`
                        : `${String(details.unmatchedEvents || 0)} events · ${String(details.unmatchedStudents || 0)} students unmatched`}
                    </p>
                  </div>
                </div>
              </CardContent>
            </Card>

            <Card>
              <CardHeader
                title="Mentor outcomes"
                subtitle="Every mentor request is retained separately so failures and partial results can be audited."
              />
              <CardContent className="p-0">
                {outcomes.length ? (
                  <MentorOutcomeTable outcomes={outcomes} kind={kind} />
                ) : (
                  <p className="px-6 py-10 text-center text-sm text-slate-500">This older fetch record does not contain mentor-level details.</p>
                )}
              </CardContent>
            </Card>
          </>
        ) : null}
      </div>
    </AppShell>
  );
}
