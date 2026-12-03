"use client";

import { useCallback, useEffect, useState } from "react";
import { AppShell } from "../../../components/layout/AppShell";
import { Alert } from "../../../components/ui/Alert";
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
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Eye,
  Download,
  RefreshCw,
  Search,
  Unlink,
} from "lucide-react";

type Plan = { id: string; name: string; code: string };
type Mentor = { id: string; firstName: string; lastName: string };
type ClassRow = {
  classId: string | null;
  classIds: string[];
  title: string;
  normalizedTitle: string;
  subjectKey: string;
  subjectExternalId: string | null;
  subjectName: string | null;
  eventCount: number;
  mentors: Array<{ id: string; name: string }>;
  studentCount: number;
  firstSession: string;
  lastSession: string;
  mappingStatus: "MAPPED" | "UNMAPPED" | "NEEDS_REVIEW";
  mappingScope: "TITLE_SUBJECT" | "LEGACY_TITLE" | null;
  payrollPlan: Plan | null;
  fallbackPayrollPlan: Plan | null;
  isMixedTitle: boolean;
  warning: string | null;
};
type Detail = {
  title: string;
  normalizedTitle: string;
  subjectKey: string;
  subjectExternalId: string | null;
  subjectName: string | null;
  mapping: {
    id: string;
    payrollPlanId: string | null;
    payrollPlan: Plan | null;
    status: string;
    scope: "TITLE_SUBJECT";
  } | null;
  legacyMapping: {
    id: string;
    payrollPlanId: string | null;
    payrollPlan: Plan | null;
    status: string;
  } | null;
  overrides: Array<{
    id: string;
    scope: "TITLE_SUBJECT_MENTOR" | "EVENT";
    payrollPlanId: string | null;
    payrollPlan: Plan | null;
    status: string;
    mentor: { id: string; name: string } | null;
    externalEventId: string | null;
  }>;
  events: Array<{
    externalId: string;
    classId: string | null;
    title: string;
    startTime: string;
    endTime: string;
    subjectExternalId: string | null;
    subjectName: string | null;
    mentor: { id: string; name: string } | null;
    studentIds: string[];
  }>;
};

type RowLimitOption = "20" | "30" | "custom" | "all";

type ApiPayload = {
  success?: boolean;
  error?: string;
  requiresConfirmation?: boolean;
  affectedEvents?: number;
  rows?: ClassRow[];
  plans?: Array<Plan & { isActive?: boolean }>;
  records?: Mentor[];
  summary?: {
    total: number;
    mapped: number;
    unmapped: number;
    needsReview: number;
    mixedTitles: number;
  };
  total?: number;
  page?: number;
  detail?: Detail;
};

async function readApiPayload(
  response: Response,
): Promise<ApiPayload> {
  const body = await response.text();
  if (!body.trim()) {
    return {
      success: false,
      error: `The server returned an empty response (HTTP ${response.status}). Please retry.`,
    };
  }
  try {
    return JSON.parse(body) as ApiPayload;
  } catch {
    return {
      success: false,
      error: `The server returned an invalid response (HTTP ${response.status}). Please retry.`,
    };
  }
}

export default function TitleMapperPage() {
  const [rows, setRows] = useState<ClassRow[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [summary, setSummary] = useState({
    total: 0,
    mapped: 0,
    unmapped: 0,
    needsReview: 0,
    mixedTitles: 0,
  });
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [rowLimit, setRowLimit] = useState<RowLimitOption>("20");
  const [customRowLimit, setCustomRowLimit] = useState("50");
  const [goToPage, setGoToPage] = useState("");
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("");
  const [payrollPlanId, setPayrollPlanId] = useState("");
  const [mentorId, setMentorId] = useState("");
  const [mentors, setMentors] = useState<Mentor[]>([]);
  const [loading, setLoading] = useState(true);
  const [notice, setNotice] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [selectedPlanId, setSelectedPlanId] = useState("");
  const [mappingScope, setMappingScope] = useState<
    "TITLE_SUBJECT" | "TITLE_SUBJECT_MENTOR" | "EVENT"
  >("TITLE_SUBJECT");
  const [selectedMentorId, setSelectedMentorId] = useState("");
  const [selectedEventId, setSelectedEventId] = useState("");
  const [planSearch, setPlanSearch] = useState("");
  const [saving, setSaving] = useState(false);
  const [unmapping, setUnmapping] = useState(false);
  const [exporting, setExporting] = useState(false);
  const resolvedRowLimit =
    rowLimit === "all"
      ? "all"
      : rowLimit === "custom"
        ? Math.min(100, Math.max(1, Number(customRowLimit) || 20))
        : Number(rowLimit);

  const load = useCallback(
    async (nextPage = 1) => {
      setLoading(true);
      try {
        const params = new URLSearchParams({
          page: String(nextPage),
          pageSize: String(resolvedRowLimit),
        });
        if (search.trim()) params.set("search", search.trim());
        if (status) params.set("status", status);
        if (payrollPlanId) params.set("payrollPlanId", payrollPlanId);
        if (mentorId) params.set("mentorId", mentorId);
        const [classesResponse, plansResponse, mentorsResponse] =
          await Promise.all([
            fetch(`/api/classcard/title-mapper?${params}`),
            fetch("/api/payroll-plans"),
            fetch("/api/records?type=mentor"),
          ]);
        const classesPayload = await readApiPayload(classesResponse);
        const plansPayload = await readApiPayload(plansResponse);
        if (!classesResponse.ok || !classesPayload.success)
          throw new Error(
            classesPayload.error || "Unable to load Classcard classes.",
          );
        setRows(classesPayload.rows || []);
        if (classesPayload.summary) setSummary(classesPayload.summary);
        setTotal(classesPayload.total || 0);
        setPage(classesPayload.page || 1);
        if (plansResponse.ok && plansPayload.success)
          setPlans(
            (plansPayload.plans || []).filter(
              (plan) => plan.isActive !== false,
            ),
          );
        if (mentorsResponse.ok) {
          const mentorsPayload = await readApiPayload(mentorsResponse);
          if (mentorsPayload.success) setMentors(mentorsPayload.records || []);
        }
      } catch (error) {
        setNotice({
          type: "error",
          message:
            error instanceof Error
              ? error.message
              : "Unable to load title mappings.",
        });
      } finally {
        setLoading(false);
      }
    },
    [mentorId, payrollPlanId, resolvedRowLimit, search, status],
  );

  useEffect(() => {
    const timer = window.setTimeout(() => void load(1), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const openDetail = async (row: ClassRow) => {
    const response = await fetch(
      `/api/classcard/title-mapper?title=${encodeURIComponent(row.title)}&subjectKey=${encodeURIComponent(row.subjectKey)}`,
    );
    const payload = await readApiPayload(response);
    if (!response.ok || !payload.success || !payload.detail) {
      setNotice({
        type: "error",
        message: payload.error || "Unable to load class details.",
      });
      return;
    }
    setDetail(payload.detail);
    setSelectedPlanId(
      payload.detail.mapping?.payrollPlanId || row.payrollPlan?.id || "",
    );
    setMappingScope("TITLE_SUBJECT");
    setSelectedMentorId(payload.detail.events[0]?.mentor?.id || "");
    setSelectedEventId(payload.detail.events[0]?.externalId || "");
    setPlanSearch("");
  };

  const scopedMapping = detail
    ? mappingScope === "TITLE_SUBJECT"
      ? detail.mapping
      : detail.overrides.find((mapping) =>
          mappingScope === "TITLE_SUBJECT_MENTOR"
            ? mapping.scope === mappingScope && mapping.mentor?.id === selectedMentorId
            : mapping.scope === mappingScope && mapping.externalEventId === selectedEventId,
        ) || null
    : null;

  const planForScope = (
    scope: typeof mappingScope,
    mentorIdForScope: string,
    eventIdForScope: string,
  ) => {
    if (!detail) return "";
    if (scope === "TITLE_SUBJECT") {
      return (
        detail.mapping?.payrollPlanId ||
        detail.legacyMapping?.payrollPlanId ||
        ""
      );
    }
    const mapping = detail.overrides.find((override) =>
      scope === "TITLE_SUBJECT_MENTOR"
        ? override.scope === scope && override.mentor?.id === mentorIdForScope
        : override.scope === scope && override.externalEventId === eventIdForScope,
    );
    return mapping?.payrollPlanId || "";
  };

  const saveMapping = async (confirmMismatch = false) => {
    if (!detail || !selectedPlanId) return;
    setSaving(true);
    try {
      const response = await fetch("/api/classcard/title-mapper", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: detail.title,
          subjectExternalId: detail.subjectExternalId,
          subjectName: detail.subjectName,
          payrollPlanId: selectedPlanId,
          scope: mappingScope,
          mentorId:
            mappingScope === "TITLE_SUBJECT_MENTOR" ? selectedMentorId : null,
          externalEventId: mappingScope === "EVENT" ? selectedEventId : null,
          confirmMismatch,
        }),
      });
      const payload = await readApiPayload(response);
      if (response.status === 409 && payload.requiresConfirmation) {
        if (window.confirm(`${payload.error} Save this mapping anyway?`)) {
          setSaving(false);
          await saveMapping(true);
        }
        return;
      }
      if (!response.ok || !payload.success)
        throw new Error(
          payload.error || "Unable to save payroll-plan mapping.",
        );
      setNotice({
        type: "success",
        message: `Saved ${mappingScope.toLowerCase().replaceAll("_", " ")} mapping across ${payload.affectedEvents} session(s).`,
      });
      setDetail(null);
      await load(page);
    } catch (error) {
      setNotice({
        type: "error",
        message:
          error instanceof Error ? error.message : "Unable to save mapping.",
      });
    } finally {
      setSaving(false);
    }
  };

  const unmapPayrollPlan = async () => {
    if (!detail || !scopedMapping) return;
    if (
      !window.confirm(
        `Unmap this ${mappingScope.toLowerCase().replaceAll("_", " ")} rule from "${detail.title}"? Historical payouts will not change.`,
      )
    )
      return;
    setUnmapping(true);
    try {
      const params = new URLSearchParams({
        title: detail.title,
        subjectExternalId: detail.subjectExternalId || "",
        subjectName: detail.subjectName || "",
        scope: mappingScope,
      });
      if (mappingScope === "TITLE_SUBJECT_MENTOR")
        params.set("mentorId", selectedMentorId);
      if (mappingScope === "EVENT") params.set("externalEventId", selectedEventId);
      const response = await fetch(
        `/api/classcard/title-mapper?${params.toString()}`,
        { method: "DELETE" },
      );
      const payload = await readApiPayload(response);
      if (!response.ok || !payload.success) {
        throw new Error(payload.error || "Unable to unmap payroll plan.");
      }
      setNotice({
        type: "success",
        message: `Unmapped the selected payroll rule for "${detail.title}".`,
      });
      setDetail(null);
      await load(page);
    } catch (error) {
      setNotice({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Unable to unmap payroll plan.",
      });
    } finally {
      setUnmapping(false);
    }
  };

  const exportMappings = async () => {
    setExporting(true);
    try {
      const params = new URLSearchParams({
        export: "1",
        page: "1",
        pageSize: "100",
      });
      if (search.trim()) params.set("search", search.trim());
      if (status) params.set("status", status);
      if (payrollPlanId) params.set("payrollPlanId", payrollPlanId);
      if (mentorId) params.set("mentorId", mentorId);
      const response = await fetch(`/api/classcard/title-mapper?${params}`);
      const payload = await readApiPayload(response);
      if (!response.ok || !payload.success)
        throw new Error(payload.error || "Unable to export title mappings.");
      const XLSX = await import("xlsx");
      const values = (payload.rows as ClassRow[]).map((row) => ({
        "Classcard Class ID": (row.classIds?.length
          ? row.classIds
          : row.classId
            ? [row.classId]
            : []
        ).join(", "),
        "Class title": row.title,
        Subject: row.subjectName || "Not configured",
        "Subject ID": row.subjectExternalId || "",
        Events: row.eventCount,
        "Mentors / students": `${row.mentors.map((mentor) => mentor.name).join(", ") || "Unmapped"} · ${row.studentCount} student${row.studentCount === 1 ? "" : "s"}`,
        "Session range": `${new Date(row.firstSession).toLocaleDateString()} to ${new Date(row.lastSession).toLocaleDateString()}`,
        "Payroll plan": row.payrollPlan
          ? `${row.payrollPlan.name} · ${row.payrollPlan.code}`
          : "",
        Status: row.mappingStatus.replace("_", " "),
      }));
      const workbook = XLSX.utils.book_new();
      const sheet = XLSX.utils.json_to_sheet(values, {
        header: [
          "Classcard Class ID",
          "Class title",
          "Subject",
          "Subject ID",
          "Events",
          "Mentors / students",
          "Session range",
          "Payroll plan",
          "Status",
        ],
      });
      sheet["!cols"] = [
        { wch: 30 },
        { wch: 36 },
        { wch: 28 },
        { wch: 16 },
        { wch: 10 },
        { wch: 44 },
        { wch: 25 },
        { wch: 34 },
        { wch: 16 },
      ];
      XLSX.utils.book_append_sheet(workbook, sheet, "Title Mapper");
      XLSX.writeFile(workbook, "classcard-title-mapper.xlsx");
    } catch (error) {
      setNotice({
        type: "error",
        message:
          error instanceof Error
            ? error.message
            : "Unable to export title mappings.",
      });
    } finally {
      setExporting(false);
    }
  };

  const pageCount =
    resolvedRowLimit === "all"
      ? 1
      : Math.max(1, Math.ceil(total / resolvedRowLimit));
  const applyGoToPage = () => {
    const requestedPage = Number(goToPage);
    if (!Number.isInteger(requestedPage) || requestedPage < 1) {
      setNotice({ type: "error", message: "Enter a valid page number." });
      return;
    }
    setGoToPage("");
    void load(Math.min(requestedPage, pageCount));
  };
  const metrics = [
    ["Title and subject groups", summary.total],
    ["Mapped", summary.mapped],
    ["Unmapped", summary.unmapped],
    ["Needs review", summary.needsReview],
    ["Mixed titles", summary.mixedTitles],
  ];
  return (
    <AppShell>
      <div className="space-y-6">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h1 className="text-2xl font-bold text-slate-900">Title Mapper</h1>
            <p className="mt-1 text-sm text-slate-500">
              Map each Classcard title and subject once. Session ranges and
              Classcard class IDs do not create duplicate mappings.
            </p>
          </div>
          <div className="flex gap-2">
            <Button
              variant="outline"
              isLoading={exporting}
              leftIcon={<Download className="h-4 w-4" />}
              onClick={() => void exportMappings()}
            >
              Export title mapper
            </Button>
            <Button
              variant="outline"
              leftIcon={<RefreshCw className="h-4 w-4" />}
              onClick={() => void load(page)}
            >
              Refresh
            </Button>
          </div>
        </div>
        {notice && (
          <Alert
            type={notice.type}
            title={notice.type === "error" ? "Title Mapper" : "Mapping saved"}
            message={notice.message}
          />
        )}
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {metrics.map(([label, value]) => (
            <Card key={String(label)}>
              <CardContent className="py-4">
                <p className="text-xs font-medium uppercase tracking-wide text-slate-500">
                  {label}
                </p>
                <p className="mt-1 text-2xl font-bold text-slate-900">
                  {value}
                </p>
              </CardContent>
            </Card>
          ))}
        </div>
        <Card>
          <CardHeader
            title="Classcard titles"
            subtitle="The same title appears separately only when Classcard reports a different subject."
          />
          <CardContent className="space-y-4">
            <div className="grid gap-3 md:grid-cols-5">
              <label className="relative md:col-span-2">
                <Search className="absolute left-3 top-2.5 h-4 w-4 text-slate-400" />
                <input
                  className="w-full rounded-lg border border-slate-200 py-2 pl-9 pr-3 text-sm"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                  placeholder="Search title, subject, subject ID, or class ID"
                />
              </label>
              <select
                className="rounded-lg border border-slate-200 p-2 text-sm"
                value={status}
                onChange={(event) => setStatus(event.target.value)}
              >
                <option value="">All statuses</option>
                <option value="MAPPED">Mapped</option>
                <option value="UNMAPPED">Unmapped</option>
                <option value="NEEDS_REVIEW">Needs review</option>
              </select>
              <select
                className="rounded-lg border border-slate-200 p-2 text-sm"
                value={mentorId}
                onChange={(event) => setMentorId(event.target.value)}
              >
                <option value="">All mentors</option>
                {mentors.map((mentor) => (
                  <option key={mentor.id} value={mentor.id}>
                    {mentor.firstName} {mentor.lastName}
                  </option>
                ))}
              </select>
              <select
                className="rounded-lg border border-slate-200 p-2 text-sm"
                value={payrollPlanId}
                onChange={(event) => setPayrollPlanId(event.target.value)}
              >
                <option value="">All payroll plans</option>
                {plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.name} · {plan.code}
                  </option>
                ))}
              </select>
            </div>
            <Button
              size="sm"
              leftIcon={<Search className="h-4 w-4" />}
              onClick={() => void load(1)}
            >
              Apply filters
            </Button>
            {loading ? (
              <p className="py-10 text-center text-sm text-slate-500">
                Loading title and subject mappings…
              </p>
            ) : (
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Title</TableHead>
                    <TableHead>Subject</TableHead>
                    <TableHead>Sessions</TableHead>
                    <TableHead>Mentors / students</TableHead>
                    <TableHead>Payroll plan</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {rows.map((row) => (
                    <TableRow key={`${row.normalizedTitle}|${row.subjectKey}`}>
                      <TableCell>
                        <p className="font-medium">{row.title}</p>
                        {row.isMixedTitle && (
                          <p className="mt-1 text-xs font-medium text-amber-700">
                            Mixed title
                          </p>
                        )}
                      </TableCell>
                      <TableCell>
                        <p>{row.subjectName || "Not configured"}</p>
                        <p className="font-mono text-xs text-slate-500">
                          {row.subjectExternalId || "No subject ID"}
                        </p>
                        {row.warning && (
                          <p className="mt-1 max-w-xs text-xs text-amber-700">
                            {row.warning}
                          </p>
                        )}
                      </TableCell>
                      <TableCell>{row.eventCount}</TableCell>
                      <TableCell>
                        <p>
                          {row.mentors
                            .map((mentor) => mentor.name)
                            .join(", ") || "Unmapped"}
                        </p>
                        <p className="text-xs text-slate-500">
                          {row.studentCount} student
                          {row.studentCount === 1 ? "" : "s"}
                        </p>
                      </TableCell>
                      <TableCell>
                        {row.payrollPlan ? (
                          <>
                            <p>{row.payrollPlan.name} · {row.payrollPlan.code}</p>
                            <p className="text-xs text-slate-500">
                              {row.mappingScope === "LEGACY_TITLE"
                                ? "Legacy title fallback"
                                : "Title + subject"}
                            </p>
                          </>
                        ) : row.fallbackPayrollPlan ? (
                          <p className="text-xs text-amber-700">
                            Review legacy plan: {row.fallbackPayrollPlan.name}
                          </p>
                        ) : "—"}
                      </TableCell>
                      <TableCell>
                        <Badge
                          size="sm"
                          variant={
                            row.mappingStatus === "MAPPED"
                              ? "success"
                              : row.mappingStatus === "NEEDS_REVIEW"
                                ? "warning"
                                : "default"
                          }
                        >
                          {row.mappingStatus.replace("_", " ")}
                        </Badge>
                      </TableCell>
                      <TableCell>
                        <Button
                          size="sm"
                          variant="outline"
                          leftIcon={<Eye className="h-4 w-4" />}
                          onClick={() => void openDetail(row)}
                        >
                          View / assign
                        </Button>
                      </TableCell>
                    </TableRow>
                  ))}
                  {rows.length === 0 && (
                    <TableRow>
                      <TableCell
                        colSpan={7}
                        className="py-10 text-center text-sm text-slate-500"
                      >
                        No stored Classcard title and subject groups match these
                        filters. Fetch events first.
                      </TableCell>
                    </TableRow>
                  )}
                </TableBody>
              </Table>
            )}
            <div className="flex flex-col gap-3 border-t border-slate-100 pt-4 text-sm lg:flex-row lg:items-center lg:justify-between">
              <div className="flex flex-wrap items-center gap-2">
                <label className="text-slate-600" htmlFor="title-mapper-rows">
                  Rows per page
                </label>
                <select
                  id="title-mapper-rows"
                  className="rounded-lg border border-slate-200 bg-white px-2 py-1.5 text-sm"
                  value={rowLimit}
                  onChange={(event) =>
                    setRowLimit(event.target.value as RowLimitOption)
                  }
                >
                  <option value="20">20</option>
                  <option value="30">30</option>
                  <option value="custom">Custom</option>
                  <option value="all">All</option>
                </select>
                {rowLimit === "custom" && (
                  <label className="flex items-center gap-2 text-slate-600">
                    <span className="sr-only">Custom rows per page</span>
                    <input
                      className="w-20 rounded-lg border border-slate-200 px-2 py-1.5 text-sm"
                      type="number"
                      min="1"
                      max="100"
                      value={customRowLimit}
                      onChange={(event) =>
                        setCustomRowLimit(event.target.value)
                      }
                    />
                    <span className="text-xs">max 100</span>
                  </label>
                )}
                <span className="text-slate-600">
                  Page {page} of {pageCount}
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <label className="flex items-center gap-2 text-slate-600">
                  <span>Go to page</span>
                  <input
                    className="w-16 rounded-lg border border-slate-200 px-2 py-1.5 text-sm"
                    type="number"
                    min="1"
                    max={pageCount}
                    value={goToPage}
                    disabled={pageCount <= 1}
                    onChange={(event) => setGoToPage(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") applyGoToPage();
                    }}
                  />
                </label>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={pageCount <= 1 || !goToPage}
                  onClick={applyGoToPage}
                >
                  Go
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  leftIcon={<ChevronLeft className="h-4 w-4" />}
                  disabled={page <= 1}
                  onClick={() => void load(page - 1)}
                >
                  Previous
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  rightIcon={<ChevronRight className="h-4 w-4" />}
                  disabled={page >= pageCount}
                  onClick={() => void load(page + 1)}
                >
                  Next
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
        <Modal
          isOpen={Boolean(detail)}
          onClose={() => setDetail(null)}
          title="Title mapping details"
          subtitle={detail?.title}
          maxWidth="2xl"
          footer={
            <>
              {scopedMapping?.status === "MAPPED" && (
                <Button
                  variant="danger"
                  disabled={saving || unmapping}
                  leftIcon={<Unlink className="h-4 w-4" />}
                  onClick={() => void unmapPayrollPlan()}
                >
                  {unmapping ? "Unmapping…" : "Unmap payroll plan"}
                </Button>
              )}
              <Button variant="outline" onClick={() => setDetail(null)}>
                Cancel
              </Button>
              <Button
                disabled={
                  !selectedPlanId ||
                  !detail?.subjectExternalId ||
                  (mappingScope === "TITLE_SUBJECT_MENTOR" && !selectedMentorId) ||
                  (mappingScope === "EVENT" && !selectedEventId) ||
                  saving ||
                  unmapping
                }
                leftIcon={<Check className="h-4 w-4" />}
                onClick={() => void saveMapping()}
              >
                {saving ? "Saving…" : "Confirm payroll plan"}
              </Button>
            </>
          }
        >
          {detail && (
            <div className="space-y-5">
              <div>
                <div className="mb-4 rounded-lg border border-slate-200 bg-slate-50 p-3">
                  <p className="font-medium text-slate-900">
                    {detail.subjectName || "Subject not configured"}
                  </p>
                  <p className="font-mono text-xs text-slate-500">
                    Subject ID: {detail.subjectExternalId || "Unavailable"}
                  </p>
                  {!detail.subjectExternalId && (
                    <p className="mt-2 text-xs font-medium text-amber-700">
                      A stable Classcard subject ID is required before a new mapping can be saved.
                    </p>
                  )}
                  {!detail.mapping && detail.legacyMapping?.payrollPlan && (
                    <p className="mt-2 text-xs text-amber-700">
                      Legacy title fallback: {detail.legacyMapping.payrollPlan.name} · {detail.legacyMapping.payrollPlan.code}. Saving creates a safer subject-specific rule.
                    </p>
                  )}
                </div>
                <label className="block text-sm font-medium text-slate-700">
                  Mapping scope
                  <select
                    className="mt-1 w-full rounded-lg border border-slate-200 p-2"
                    value={mappingScope}
                    onChange={(event) => {
                      const scope = event.target.value as typeof mappingScope;
                      setMappingScope(scope);
                      setSelectedPlanId(
                        planForScope(scope, selectedMentorId, selectedEventId),
                      );
                    }}
                  >
                    <option value="TITLE_SUBJECT">This title and subject</option>
                    <option value="TITLE_SUBJECT_MENTOR">This title, subject, and mentor</option>
                    <option value="EVENT">One Classcard event</option>
                  </select>
                </label>
                {mappingScope === "TITLE_SUBJECT_MENTOR" && (
                  <label className="mt-3 block text-sm font-medium text-slate-700">
                    Mentor exception
                    <select
                      className="mt-1 w-full rounded-lg border border-slate-200 p-2"
                      value={selectedMentorId}
                      onChange={(event) => {
                        setSelectedMentorId(event.target.value);
                        setSelectedPlanId(
                          planForScope(
                            "TITLE_SUBJECT_MENTOR",
                            event.target.value,
                            selectedEventId,
                          ),
                        );
                      }}
                    >
                      <option value="">Select mentor</option>
                      {[...new Map(detail.events.filter((event) => event.mentor).map((event) => [event.mentor!.id, event.mentor!])).values()].map((mentor) => (
                        <option key={mentor.id} value={mentor.id}>{mentor.name}</option>
                      ))}
                    </select>
                  </label>
                )}
                {mappingScope === "EVENT" && (
                  <label className="mt-3 block text-sm font-medium text-slate-700">
                    Event override
                    <select
                      className="mt-1 w-full rounded-lg border border-slate-200 p-2"
                      value={selectedEventId}
                      onChange={(event) => {
                        setSelectedEventId(event.target.value);
                        setSelectedPlanId(
                          planForScope(
                            "EVENT",
                            selectedMentorId,
                            event.target.value,
                          ),
                        );
                      }}
                    >
                      <option value="">Select event</option>
                      {detail.events.map((event) => (
                        <option key={event.externalId} value={event.externalId}>
                          {event.externalId} · {new Date(event.startTime).toLocaleString()} · {event.mentor?.name || "Unmapped"}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label className="text-sm font-medium text-slate-700">
                  Search payroll plan
                  <input
                    className="mt-1 w-full rounded-lg border border-slate-200 p-2"
                    value={planSearch}
                    onChange={(event) => setPlanSearch(event.target.value)}
                    placeholder="Search plan name or ID"
                  />
                </label>
                <label className="mt-3 block text-sm font-medium text-slate-700">
                  Payroll plan
                  <select
                    className="mt-1 w-full rounded-lg border border-slate-200 p-2"
                    value={selectedPlanId}
                    onChange={(event) => setSelectedPlanId(event.target.value)}
                  >
                    <option value="">Select a payroll plan</option>
                    {plans
                      .filter(
                        (plan) =>
                          !planSearch.trim() ||
                          `${plan.name} ${plan.code} ${plan.id}`
                            .toLowerCase()
                            .includes(planSearch.trim().toLowerCase()),
                      )
                      .map((plan) => (
                        <option key={plan.id} value={plan.id}>
                          {plan.name} · {plan.code} · {plan.id}
                        </option>
                      ))}
                  </select>
                </label>
              </div>
              <div className="rounded-lg border border-slate-200">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Event</TableHead>
                      <TableHead>When</TableHead>
                      <TableHead>Mentor</TableHead>
                      <TableHead>Students</TableHead>
                      <TableHead>Subject</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {detail.events.map((event) => (
                      <TableRow key={event.externalId}>
                        <TableCell>
                          <p>{event.title || "Untitled"}</p>
                          <p className="font-mono text-xs text-slate-500">
                            {event.externalId}
                          </p>
                        </TableCell>
                        <TableCell>
                          {new Date(event.startTime).toLocaleString()}
                        </TableCell>
                        <TableCell>{event.mentor?.name || "Unmapped"}</TableCell>
                        <TableCell>{event.studentIds.length}</TableCell>
                        <TableCell>
                          {event.subjectName || "Not configured"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>
              {detail.overrides.length > 0 && (
                <div className="rounded-lg border border-slate-200 p-3">
                  <p className="text-sm font-semibold text-slate-900">Saved exceptions</p>
                  <div className="mt-2 space-y-2 text-xs text-slate-600">
                    {detail.overrides.map((override) => (
                      <p key={override.id}>
                        {override.scope === "EVENT"
                          ? `Event ${override.externalEventId}`
                          : `Mentor ${override.mentor?.name || "Unmapped"}`}
                        {" → "}
                        {override.payrollPlan
                          ? `${override.payrollPlan.name} · ${override.payrollPlan.code}`
                          : override.status.replaceAll("_", " ")}
                      </p>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </Modal>
      </div>
    </AppShell>
  );
}
