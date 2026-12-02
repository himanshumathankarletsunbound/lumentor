import Link from "next/link";
import { Eye } from "lucide-react";
import { Badge } from "../ui/Badge";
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
  fetchHistoryKind,
} from "../../lib/classcard/fetch-history";

export function FetchHistoryTable({
  history,
  emptyMessage = "No completed event or attendance fetches yet.",
}: {
  history: FetchHistoryRecord[];
  emptyMessage?: string;
}) {
  if (!history.length) {
    return (
      <p className="py-8 text-center text-sm text-slate-500">{emptyMessage}</p>
    );
  }

  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Type</TableHead>
          <TableHead>Date range</TableHead>
          <TableHead>Mentors</TableHead>
          <TableHead>Results</TableHead>
          <TableHead>Completed</TableHead>
          <TableHead className="text-right">Action</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {history.map((item) => {
          const detail = item.details || {};
          const kind = fetchHistoryKind(item);
          return (
            <TableRow key={item.id}>
              <TableCell>
                <Badge size="sm" variant={kind === "attendance" ? "info" : "success"}>
                  {kind === "attendance" ? "Attendance" : "Events"}
                </Badge>
              </TableCell>
              <TableCell className="whitespace-nowrap text-xs">
                {String(detail.start || "—")} to {String(detail.end || "—")}
              </TableCell>
              <TableCell className="whitespace-nowrap text-xs">
                <span className="font-semibold text-emerald-700">
                  {String(detail.mentorsSucceeded || 0)} successful
                </span>
                <span className="text-slate-400"> · </span>
                <span className={Number(detail.mentorsFailed || 0) ? "font-semibold text-rose-700" : "text-slate-500"}>
                  {String(detail.mentorsFailed || 0)} failed
                </span>
              </TableCell>
              <TableCell className="min-w-56 text-xs">
                {kind === "attendance"
                  ? `${String(detail.mapped || 0)} mapped · ${String(detail.unmatchedEvents || 0)} events and ${String(detail.unmatchedStudents || 0)} students unmatched`
                  : `${String(detail.uniqueEvents || 0)} unique events · ${String(detail.duplicateEventsIgnored || 0)} duplicates ignored`}
              </TableCell>
              <TableCell className="whitespace-nowrap text-xs text-slate-600">
                {new Date(item.createdAt).toLocaleString()}
              </TableCell>
              <TableCell className="text-right">
                <Link
                  href={`/finance/fetch-data/history/${item.id}`}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-2.5 py-1.5 text-xs font-medium text-slate-700 shadow-xs transition hover:border-indigo-200 hover:bg-indigo-50 hover:text-indigo-700 focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
                >
                  <Eye className="h-3.5 w-3.5" />
                  View
                </Link>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}
