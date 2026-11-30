"use client";

import React, { useState, useMemo } from "react";
import { AppShell } from "../../../components/layout/AppShell";
import { db } from "../../../lib/db/store";
import {
  Table,
  TableHeader,
  TableRow,
  TableHead,
  TableBody,
  TableCell,
  TableEmptyState,
} from "../../../components/ui/Table";
import { Badge } from "../../../components/ui/Badge";
import { Button } from "../../../components/ui/Button";
import { CalendarEventModal } from "../../../components/calendar/CalendarEventModal";
import { ClassEvent } from "../../../lib/types/models";
import { Search } from "lucide-react";
import { formatDate, formatTime } from "../../../lib/utils/formatters";

const attendanceLabel = (classEvent: ClassEvent) => {
  if (classEvent.students.length === 0) return "Unmarked";

  const labels = {
    PRESENT: "Present",
    LATE: "Late",
    ABSENT: "Absent",
    ABSENT_BILLABLE: "Absent Billable",
    EXCUSED: "Cancel",
    UNMARKED: "Unmarked",
  } as const;
  const counts = classEvent.students.reduce<Record<string, number>>(
    (result, student) => {
      result[student.attendanceStatus] =
        (result[student.attendanceStatus] || 0) + 1;
      return result;
    },
    {},
  );

  return Object.entries(counts)
    .map(([status, count]) =>
      classEvent.students.length === 1
        ? labels[status as keyof typeof labels]
        : `${labels[status as keyof typeof labels]} ${count}`,
    )
    .join(" · ");
};

export default function ClassesPage() {
  const [classes, setClasses] = useState<ClassEvent[]>([]);
  const [selectedEvent, setSelectedEvent] = useState<ClassEvent | null>(null);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("ALL");
  const [branchFilter, setBranchFilter] = useState("ALL");
  const [subjectFilter, setSubjectFilter] = useState("ALL");
  const [mentorFilter, setMentorFilter] = useState("ALL");
  const [dateFilter, setDateFilter] = useState("");

  const branches = db.getBranches();
  const subjects = Array.from(
    new Map(
      classes.map((item) => [
        item.subjectId,
        { id: item.subjectId, name: item.subjectName },
      ]),
    ).values(),
  );
  const mentors = Array.from(
    new Map(
      classes.map((item) => [
        item.mentorId,
        { id: item.mentorId, name: item.mentorName },
      ]),
    ).values(),
  );

  const refreshClasses = async () => {
    try {
      const res = await fetch("/api/classes");
      const json = await res.json();
      if (json.success && json.classes) {
        setClasses(json.classes);
        if (typeof db.initClient === "function") {
          db.initClient({ ...db.getSnapshot(), classes: json.classes });
        }
      }
    } catch (e) {
      console.warn("Failed to refresh classes from API:", e);
    }
  };

  React.useEffect(() => {
    const timer = window.setTimeout(() => void refreshClasses(), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const filtered = useMemo(() => {
    return classes.filter((c) => {
      if (statusFilter !== "ALL" && c.status !== statusFilter) return false;
      if (branchFilter !== "ALL" && c.branchId !== branchFilter) return false;
      if (subjectFilter !== "ALL" && c.subjectId !== subjectFilter)
        return false;
      if (mentorFilter !== "ALL" && c.mentorId !== mentorFilter) return false;
      if (dateFilter && !c.startTime.startsWith(dateFilter)) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        if (
          !c.title.toLowerCase().includes(q) &&
          !c.mentorName.toLowerCase().includes(q) &&
          !c.students.some((s) => s.studentName.toLowerCase().includes(q))
        ) {
          return false;
        }
      }
      return true;
    });
  }, [
    classes,
    statusFilter,
    branchFilter,
    subjectFilter,
    mentorFilter,
    dateFilter,
    search,
  ]);

  const handleSaveClass = async (updated: ClassEvent) => {
    const attendanceResponse = await fetch("/api/attendance", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        classId: updated.id,
        roster: updated.students.map((student) => ({
          studentId: student.studentId,
          attendanceStatus: student.attendanceStatus,
          notes: student.notes,
        })),
      }),
    });
    const attendanceResult = await attendanceResponse.json();
    if (!attendanceResponse.ok || !attendanceResult.success) {
      throw new Error(attendanceResult.error || "Unable to save attendance changes.");
    }

    const classResponse = await fetch("/api/classes", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        id: updated.id,
        status: updated.status,
        cancellationReason: updated.cancellationReason,
        cancelledBy: updated.cancelledBy,
        notes: updated.notes,
        room: updated.room,
      }),
    });
    const classResult = await classResponse.json();
    if (!classResponse.ok || !classResult.success) {
      throw new Error(classResult.error || "Attendance was saved, but the class details could not be updated.");
    }
    const saved = classResult.class as ClassEvent;
    setClasses((current) =>
      current.map((item) => (item.id === saved.id ? saved : item)),
    );
    if (typeof db.initClient === "function") {
      db.initClient({ ...db.getSnapshot(), classes: classes.map((item) => (item.id === saved.id ? saved : item)) });
    }
  };

  return (
    <AppShell>
      <div className="space-y-4">
        {/* Header */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div>
            <h1 className="text-2xl font-bold text-slate-900 tracking-tight">
              Classes & Sessions
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              Directory of scheduled, completed, and cancelled instructional
              sessions.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <span className="text-xs text-slate-500 font-medium">
              Showing {filtered.length} of {classes.length} sessions
            </span>
          </div>
        </div>

        {/* Filters */}
        <div className="bg-white p-3.5 rounded-xl border border-slate-200 shadow-2xs flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2.5 flex-1">
            <div className="relative flex-1 min-w-[200px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-2.5" />
              <input
                type="text"
                placeholder="Search class title, mentor, student..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                className="w-full pl-8 pr-3 py-1.5 bg-slate-50 border border-slate-200 rounded-lg text-xs focus:outline-none focus:ring-1 focus:ring-indigo-500"
              />
            </div>

            <select
              value={branchFilter}
              onChange={(e) => setBranchFilter(e.target.value)}
              aria-label="Filter by Branch Location"
              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 font-medium text-slate-700"
            >
              <option value="ALL">All Branches</option>
              {branches.map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <select
              value={subjectFilter}
              onChange={(e) => setSubjectFilter(e.target.value)}
              aria-label="Filter by Subject"
              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 font-medium text-slate-700"
            >
              <option value="ALL">All Subjects</option>
              {subjects.map((subject) => (
                <option key={subject.id} value={subject.id}>
                  {subject.name}
                </option>
              ))}
            </select>
            <select
              value={mentorFilter}
              onChange={(e) => setMentorFilter(e.target.value)}
              aria-label="Filter by Mentor"
              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 font-medium text-slate-700"
            >
              <option value="ALL">All Mentors</option>
              {mentors.map((mentor) => (
                <option key={mentor.id} value={mentor.id}>
                  {mentor.name}
                </option>
              ))}
            </select>
            <input
              type="date"
              value={dateFilter}
              onChange={(e) => setDateFilter(e.target.value)}
              aria-label="Filter by Date"
              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 font-medium text-slate-700"
            />

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filter by Class Status"
              className="bg-slate-50 border border-slate-200 rounded-lg px-2.5 py-1.5 font-medium text-slate-700"
            >
              <option value="ALL">All Statuses</option>
              <option value="SCHEDULED">Scheduled</option>
              <option value="COMPLETED">Completed</option>
              <option value="CANCELLED">Cancelled</option>
              <option value="LATE_CANCELLED">Late Cancelled</option>
            </select>
          </div>
        </div>

        {/* Classes Table */}
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Class / Session Title</TableHead>
              <TableHead>Subject</TableHead>
              <TableHead>Mentor</TableHead>
              <TableHead>Date & Time</TableHead>
              <TableHead>Students / Roster</TableHead>
              <TableHead>Class Status</TableHead>
              <TableHead>Attendance</TableHead>
              <TableHead className="text-right">Action</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {filtered.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8}>
                  <TableEmptyState
                    title="No sessions match filter"
                    description="Try adjusting your search criteria or resetting filters."
                  />
                </TableCell>
              </TableRow>
            ) : (
              filtered.map((cls) => (
                <TableRow
                  key={cls.id}
                  className="cursor-pointer"
                  onClick={() => setSelectedEvent(cls)}
                >
                  <TableCell className="font-semibold text-slate-900">
                    <p className="hover:text-indigo-600 transition-colors">
                      {cls.title}
                    </p>
                    <p className="text-[11px] text-slate-400 font-normal">
                      {cls.branchName} {cls.room ? `• ${cls.room}` : ""}
                    </p>
                  </TableCell>
                  <TableCell>
                    <span className="text-xs font-medium text-slate-700">
                      {cls.subjectName}
                    </span>
                  </TableCell>
                  <TableCell>
                    <span className="text-xs font-semibold text-slate-800">
                      {cls.mentorName}
                    </span>
                  </TableCell>
                  <TableCell className="text-xs text-slate-600">
                    <p>{formatDate(cls.startTime)}</p>
                    <p className="text-slate-400 text-[11px]">
                      {formatTime(cls.startTime)} ({cls.durationMinutes}m)
                    </p>
                  </TableCell>
                  <TableCell>
                    <span className="text-xs text-slate-600">
                      {cls.students.map((s) => s.studentName).join(", ") ||
                        "None"}
                    </span>
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        cls.status === "COMPLETED"
                          ? "success"
                          : cls.status === "SCHEDULED"
                            ? "info"
                            : cls.status === "LATE_CANCELLED"
                              ? "danger"
                              : "neutral"
                      }
                      size="sm"
                      dot
                    >
                      {cls.status}
                    </Badge>
                    {(cls.status === "CANCELLED" ||
                      cls.status === "LATE_CANCELLED") &&
                      cls.cancellationReason && (
                        <p className="mt-1 max-w-44 text-[11px] text-slate-500">
                          {cls.cancellationReason}
                        </p>
                      )}
                  </TableCell>
                  <TableCell>
                    <Badge
                      variant={
                        cls.attendanceStatusSummary === "ALL_PRESENT"
                          ? "success"
                          : cls.attendanceStatusSummary === "UNMARKED"
                            ? "warning"
                            : cls.attendanceStatusSummary === "ALL_ABSENT"
                              ? "danger"
                              : "info"
                      }
                      size="sm"
                    >
                      {attendanceLabel(cls)}
                    </Badge>
                  </TableCell>
                  <TableCell className="text-right">
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => setSelectedEvent(cls)}
                    >
                      Details
                    </Button>
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>

        {/* Modal */}
        <CalendarEventModal
          isOpen={Boolean(selectedEvent)}
          onClose={() => setSelectedEvent(null)}
          classEvent={selectedEvent}
          onSave={handleSaveClass}
        />
      </div>
    </AppShell>
  );
}
