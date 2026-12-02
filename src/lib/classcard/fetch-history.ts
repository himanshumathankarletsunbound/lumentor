export type FetchHistoryKind = "events" | "attendance";

export interface MentorFetchOutcome {
  mentorId?: string;
  mentorName?: string;
  classcardId?: string;
  status?: "SUCCESS" | "FAILED" | string;
  startedAt?: string;
  completedAt?: string;
  durationMs?: number;
  fetched?: number;
  events?: number;
  uniqueEvents?: number;
  duplicatesIgnored?: number;
  saved?: number;
  materialized?: number;
  missingSubject?: number;
  unmappedMentor?: number;
  mapped?: number;
  unmatchedEvents?: number;
  unmatchedStudents?: number;
  error?: string;
}

export interface FetchHistoryRecord {
  id: string;
  action: string;
  createdAt: string;
  details: Record<string, unknown>;
}

export interface FetchHistoryPagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export function fetchHistoryKind(record: FetchHistoryRecord): FetchHistoryKind {
  return record.action.includes("ATTENDANCE") ? "attendance" : "events";
}

export function mentorOutcomes(record: FetchHistoryRecord): MentorFetchOutcome[] {
  return Array.isArray(record.details?.mentorOutcomes)
    ? (record.details.mentorOutcomes as MentorFetchOutcome[])
    : [];
}
