import { NextRequest, NextResponse } from "next/server";
import {
  authorizationErrorAsync,
  getSessionUserAsync,
} from "../../../../lib/auth/server";
import { prisma } from "../../../../lib/db/prisma";
import { ensureServerPersistence } from "../../../../lib/db/server-initialization";
import {
  eventPayrollMappingKey,
  normalizeClasscardTitle,
  subjectMappingKey,
  titleSubjectMappingKey,
  titleSubjectMentorMappingKey,
  type ClasscardPayrollMappingScope,
} from "../../../../lib/classcard/payroll-mapping";

type RawRecord = Record<string, unknown>;

function object(value: unknown): RawRecord {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as RawRecord)
    : {};
}

function text(value: unknown): string {
  return String(value ?? "").trim();
}

function rawClassId(payload: unknown): string {
  const record = object(payload);
  const classRecord = object(record.class);
  return text(
    record.gibbonCourseClassID || record.gibbonCourseClassId ||
      classRecord.gibbonCourseClassID || classRecord.gibbonCourseClassId,
  );
}

function rawTitle(payload: unknown): string {
  const record = object(payload);
  return text(record.title || record.name || object(record.event).title);
}

function eventTitle(event: {
  rawPayload: unknown;
  classcardTitle?: string | null;
  subjectName?: string | null;
}): string {
  return text(event.classcardTitle) || rawTitle(event.rawPayload) || text(event.subjectName);
}

function rawStudentIds(payload: unknown): string[] {
  const record = object(payload);
  const values = record.studentDetails || record.student_details || record.students;
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map(object).map((student) =>
    text(student.user_detail_id || student.student_id || student.user_id),
  ).filter(Boolean))];
}

function validScope(value: string): value is ClasscardPayrollMappingScope {
  return ["TITLE_SUBJECT", "TITLE_SUBJECT_MENTOR", "EVENT"].includes(value);
}

function mappingKey(input: {
  scope: ClasscardPayrollMappingScope;
  normalizedTitle: string;
  subjectExternalId?: string | null;
  subjectName?: string | null;
  mentorId?: string | null;
  externalEventId?: string | null;
}): string {
  if (input.scope === "EVENT") return eventPayrollMappingKey(input.externalEventId || "");
  if (input.scope === "TITLE_SUBJECT_MENTOR") {
    return titleSubjectMentorMappingKey(
      input.normalizedTitle,
      input.subjectExternalId,
      input.subjectName,
      input.mentorId || "",
    );
  }
  return titleSubjectMappingKey(
    input.normalizedTitle,
    input.subjectExternalId,
    input.subjectName,
  );
}

const planSelect = { id: true, name: true, code: true } as const;

export async function GET(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(req, "payroll_rules", "view");
  if (denied) return denied;

  const url = new URL(req.url);
  const requestedTitle = text(url.searchParams.get("title"));
  const requestedSubjectKey = text(url.searchParams.get("subjectKey"));
  const search = text(url.searchParams.get("search")).toLowerCase();
  const status = text(url.searchParams.get("status"));
  const mentorId = text(url.searchParams.get("mentorId"));
  const payrollPlanId = text(url.searchParams.get("payrollPlanId"));
  const page = Math.max(1, Number(url.searchParams.get("page") || 1));
  const showAllRows = url.searchParams.get("pageSize") === "all";
  const pageSize = showAllRows
    ? 0
    : Math.min(100, Math.max(1, Number(url.searchParams.get("pageSize") || 20)));
  const exportAll = url.searchParams.get("export") === "1";

  if (requestedTitle) {
    const normalizedTitle = normalizeClasscardTitle(requestedTitle);
    const titleEvents = await prisma.classcardEvent.findMany({
      where: { titleKey: normalizedTitle },
      orderBy: { startTime: "desc" },
      select: {
        externalId: true,
        gibbonCourseClassId: true,
        subjectExternalId: true,
        subjectName: true,
        classcardTitle: true,
        startTime: true,
        endTime: true,
        rawPayload: true,
        mentor: { select: { id: true, firstName: true, lastName: true } },
      },
    });
    const matchingEvents = requestedSubjectKey
      ? titleEvents.filter((event) =>
          subjectMappingKey(event.subjectExternalId, event.subjectName) === requestedSubjectKey,
        )
      : titleEvents;
    if (!matchingEvents.length) {
      return NextResponse.json(
        { success: false, error: "No Classcard sessions match this title and subject." },
        { status: 404 },
      );
    }
    const subjectExternalId = matchingEvents[0]?.subjectExternalId || null;
    const subjectName = matchingEvents[0]?.subjectName || null;
    const defaultKey = titleSubjectMappingKey(
      normalizedTitle,
      subjectExternalId,
      subjectName,
    );
    const [rules, legacyMapping] = await Promise.all([
      prisma.classcardPayrollMapping.findMany({
        where: {
          normalizedTitle,
          OR: [
            ...(defaultKey ? [{ mappingKey: defaultKey }] : []),
            { externalEventId: { in: matchingEvents.map((event) => event.externalId) } },
            {
              subjectExternalId: subjectExternalId || undefined,
              scope: "TITLE_SUBJECT_MENTOR",
            },
          ],
        },
        include: {
          payrollPlan: { select: planSelect },
          mentor: { select: { id: true, firstName: true, lastName: true } },
        },
      }),
      prisma.classcardTitleMapping.findUnique({
        where: { normalizedTitle },
        include: { payrollPlan: { select: planSelect } },
      }),
    ]);
    const directMapping = rules.find(
      (rule) => rule.scope === "TITLE_SUBJECT" && rule.mappingKey === defaultKey,
    );
    return NextResponse.json({
      success: true,
      detail: {
        title: requestedTitle,
        normalizedTitle,
        subjectKey: subjectMappingKey(subjectExternalId, subjectName),
        subjectExternalId,
        subjectName,
        mapping: directMapping ? {
          id: directMapping.id,
          payrollPlanId: directMapping.payrollPlanId,
          payrollPlan: directMapping.payrollPlan,
          status: directMapping.status,
          scope: directMapping.scope,
        } : null,
        legacyMapping: legacyMapping ? {
          id: legacyMapping.id,
          payrollPlanId: legacyMapping.payrollPlanId,
          payrollPlan: legacyMapping.payrollPlan,
          status: legacyMapping.status,
        } : null,
        overrides: rules.filter((rule) => rule.scope !== "TITLE_SUBJECT").map((rule) => ({
          id: rule.id,
          scope: rule.scope,
          payrollPlanId: rule.payrollPlanId,
          payrollPlan: rule.payrollPlan,
          status: rule.status,
          mentor: rule.mentor ? {
            id: rule.mentor.id,
            name: `${rule.mentor.firstName} ${rule.mentor.lastName}`.trim(),
          } : null,
          externalEventId: rule.externalEventId,
        })),
        events: matchingEvents.map((event) => ({
          externalId: event.externalId,
          classId: event.gibbonCourseClassId,
          title: event.classcardTitle || eventTitle(event),
          startTime: event.startTime,
          endTime: event.endTime,
          subjectExternalId: event.subjectExternalId,
          subjectName: event.subjectName,
          mentor: event.mentor ? {
            id: event.mentor.id,
            name: `${event.mentor.firstName} ${event.mentor.lastName}`.trim(),
          } : null,
          studentIds: rawStudentIds(event.rawPayload),
        })),
      },
    });
  }

  const events = await prisma.classcardEvent.findMany({
    where: mentorId ? { mentorId } : undefined,
    orderBy: { startTime: "desc" },
    select: {
      externalId: true,
      gibbonCourseClassId: true,
      subjectExternalId: true,
      subjectName: true,
      classcardTitle: true,
      titleKey: true,
      startTime: true,
      rawPayload: true,
      mentor: { select: { id: true, firstName: true, lastName: true } },
    },
  });
  const [rules, legacyMappings] = await Promise.all([
    prisma.classcardPayrollMapping.findMany({
      include: { payrollPlan: { select: planSelect } },
    }),
    prisma.classcardTitleMapping.findMany({
      include: { payrollPlan: { select: planSelect } },
    }),
  ]);
  const rulesByKey = new Map(rules.map((rule) => [rule.mappingKey, rule]));
  const legacyByTitle = new Map(
    legacyMappings.map((mapping) => [mapping.normalizedTitle, mapping]),
  );
  const subjectsByTitle = new Map<string, Set<string>>();
  for (const event of events) {
    const normalizedTitle = event.titleKey || normalizeClasscardTitle(eventTitle(event));
    const currentSubjectKey = subjectMappingKey(event.subjectExternalId, event.subjectName) || "missing";
    const subjects = subjectsByTitle.get(normalizedTitle) || new Set<string>();
    subjects.add(currentSubjectKey);
    subjectsByTitle.set(normalizedTitle, subjects);
  }

  type Group = {
    classId: string | null;
    classIds: Set<string>;
    title: string;
    normalizedTitle: string;
    eventCount: number;
    mentors: Map<string, string>;
    studentIds: Set<string>;
    firstSession: Date;
    lastSession: Date;
    subjectKey: string;
    subjectExternalId: string | null;
    subjectName: string | null;
    eventIds: string[];
  };
  const groups = new Map<string, Group>();
  for (const event of events) {
    const title = eventTitle(event);
    const normalizedTitle = event.titleKey || normalizeClasscardTitle(title);
    const currentSubjectKey = subjectMappingKey(event.subjectExternalId, event.subjectName) || "missing";
    const key = `${normalizedTitle}|${currentSubjectKey}`;
    const classId = event.gibbonCourseClassId || rawClassId(event.rawPayload);
    const group = groups.get(key) || {
      classId: classId || null,
      classIds: new Set<string>(),
      title,
      normalizedTitle,
      eventCount: 0,
      mentors: new Map<string, string>(),
      studentIds: new Set<string>(),
      firstSession: event.startTime,
      lastSession: event.startTime,
      subjectKey: currentSubjectKey,
      subjectExternalId: event.subjectExternalId,
      subjectName: event.subjectName,
      eventIds: [],
    };
    if (classId) group.classIds.add(classId);
    group.eventCount += 1;
    group.eventIds.push(event.externalId);
    if (event.mentor) {
      group.mentors.set(
        event.mentor.id,
        `${event.mentor.firstName} ${event.mentor.lastName}`.trim(),
      );
    }
    rawStudentIds(event.rawPayload).forEach((id) => group.studentIds.add(id));
    if (event.startTime < group.firstSession) group.firstSession = event.startTime;
    if (event.startTime > group.lastSession) group.lastSession = event.startTime;
    groups.set(key, group);
  }

  const allRows = [...groups.values()].map((group) => {
    const directKey = titleSubjectMappingKey(
      group.normalizedTitle,
      group.subjectExternalId,
      group.subjectName,
    );
    const direct = directKey ? rulesByKey.get(directKey) : undefined;
    const legacy = legacyByTitle.get(group.normalizedTitle);
    const isMixedTitle = (subjectsByTitle.get(group.normalizedTitle)?.size || 0) > 1;
    const missingSubject = !group.subjectExternalId;
    const unsafeLegacyFallback = isMixedTitle && !direct;
    const effective = direct || (!unsafeLegacyFallback ? legacy : undefined);
    const mappingStatus = missingSubject || unsafeLegacyFallback
      ? "NEEDS_REVIEW"
      : effective?.status || "UNMAPPED";
    return {
      classId: group.classId,
      classIds: [...group.classIds],
      title: group.title || "Untitled event",
      normalizedTitle: group.normalizedTitle,
      subjectKey: group.subjectKey,
      subjectExternalId: group.subjectExternalId,
      subjectName: group.subjectName,
      eventCount: group.eventCount,
      mentors: [...group.mentors.entries()].map(([id, name]) => ({ id, name })),
      studentCount: group.studentIds.size,
      firstSession: group.firstSession,
      lastSession: group.lastSession,
      mappingStatus,
      mappingScope: direct ? "TITLE_SUBJECT" : effective ? "LEGACY_TITLE" : null,
      payrollPlan: effective?.payrollPlan || null,
      fallbackPayrollPlan: unsafeLegacyFallback ? legacy?.payrollPlan || null : null,
      isMixedTitle,
      warning: missingSubject
        ? "Classcard subject ID is unavailable. Review this group before payroll."
        : unsafeLegacyFallback
          ? "This title contains multiple subjects. Assign a plan to this subject group."
          : null,
      eventIds: group.eventIds,
    };
  });
  const summary = {
    total: allRows.length,
    mapped: allRows.filter((row) => row.mappingStatus === "MAPPED").length,
    unmapped: allRows.filter((row) => row.mappingStatus === "UNMAPPED").length,
    needsReview: allRows.filter((row) => row.mappingStatus === "NEEDS_REVIEW").length,
    mixedTitles: new Set(
      allRows.filter((row) => row.isMixedTitle).map((row) => row.normalizedTitle),
    ).size,
  };
  const rows = allRows.filter((row) => {
    const matchesSearch = !search || row.title.toLowerCase().includes(search) ||
      (row.subjectName || "").toLowerCase().includes(search) ||
      (row.subjectExternalId || "").toLowerCase().includes(search) ||
      row.classIds.some((classId) => classId.toLowerCase().includes(search));
    const matchesStatus = !status || row.mappingStatus === status;
    const matchesPlan = !payrollPlanId || row.payrollPlan?.id === payrollPlanId;
    return matchesSearch && matchesStatus && matchesPlan;
  }).sort((a, b) => b.lastSession.getTime() - a.lastSession.getTime());
  const start = showAllRows ? 0 : (page - 1) * pageSize;
  return NextResponse.json({
    success: true,
    summary,
    total: rows.length,
    page: showAllRows ? 1 : page,
    pageSize: showAllRows ? rows.length : pageSize,
    rows: exportAll || showAllRows ? rows : rows.slice(start, start + pageSize),
  });
}

export async function POST(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(req, "payroll_rules", "edit");
  if (denied) return denied;
  const user = await getSessionUserAsync(req);
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const requestedTitle = text(body.title);
  const normalizedTitle = normalizeClasscardTitle(requestedTitle);
  const subjectExternalId = text(body.subjectExternalId) || null;
  const subjectName = text(body.subjectName) || null;
  const payrollPlanId = text(body.payrollPlanId);
  const mentorId = text(body.mentorId) || null;
  const externalEventId = text(body.externalEventId) || null;
  const requestedScope = text(body.scope) || "TITLE_SUBJECT";
  const confirmMismatch = body.confirmMismatch === true;
  if (!validScope(requestedScope)) {
    return NextResponse.json(
      { success: false, error: "Select a supported mapping scope." },
      { status: 400 },
    );
  }
  if (!requestedTitle || !subjectExternalId) {
    return NextResponse.json(
      { success: false, error: "A Classcard title and stable subject ID are required for payroll mapping." },
      { status: 400 },
    );
  }
  if (requestedScope === "TITLE_SUBJECT_MENTOR" && !mentorId) {
    return NextResponse.json(
      { success: false, error: "Select the mentor for this mapping exception." },
      { status: 400 },
    );
  }
  if (requestedScope === "EVENT" && !externalEventId) {
    return NextResponse.json(
      { success: false, error: "Select the Classcard event to override." },
      { status: 400 },
    );
  }
  if (!payrollPlanId) {
    return NextResponse.json(
      { success: false, error: "Select an existing payroll plan." },
      { status: 400 },
    );
  }
  const plan = await prisma.payrollPlan.findFirst({
    where: { id: payrollPlanId, isActive: true },
    select: planSelect,
  });
  if (!plan) {
    return NextResponse.json(
      { success: false, error: "The selected payroll plan does not exist or is inactive." },
      { status: 400 },
    );
  }
  const matchingEvents = await prisma.classcardEvent.findMany({
    where: {
      titleKey: normalizedTitle,
      subjectExternalId,
      ...(requestedScope === "TITLE_SUBJECT_MENTOR" ? { mentorId } : {}),
      ...(requestedScope === "EVENT" ? { externalId: externalEventId! } : {}),
    },
    select: { externalId: true },
  });
  if (!matchingEvents.length) {
    return NextResponse.json(
      { success: false, error: "No Classcard sessions match the requested mapping scope." },
      { status: 404 },
    );
  }
  const isTrialSubject = (subjectName || "").toLowerCase().includes("trial");
  const isDemoPlan = plan.code.toUpperCase().startsWith("DEMO-");
  if (isTrialSubject !== isDemoPlan && !confirmMismatch) {
    return NextResponse.json(
      {
        success: false,
        requiresConfirmation: true,
        error: isTrialSubject
          ? `This is a trial subject, but ${plan.code} is not identified as a demo plan.`
          : `${plan.code} is a demo plan, but this is not a trial subject.`,
      },
      { status: 409 },
    );
  }
  const key = mappingKey({
    scope: requestedScope,
    normalizedTitle,
    subjectExternalId,
    subjectName,
    mentorId,
    externalEventId,
  });
  if (!key) {
    return NextResponse.json(
      { success: false, error: "The mapping target is incomplete." },
      { status: 400 },
    );
  }
  const mappedAt = new Date();
  const mapping = await prisma.classcardPayrollMapping.upsert({
    where: { mappingKey: key },
    create: {
      mappingKey: key,
      scope: requestedScope,
      normalizedTitle,
      displayTitle: requestedTitle,
      subjectExternalId,
      subjectName,
      mentorId: requestedScope === "TITLE_SUBJECT_MENTOR" ? mentorId : null,
      externalEventId: requestedScope === "EVENT" ? externalEventId : null,
      payrollPlanId: plan.id,
      status: "MAPPED",
      mappedById: user?.id,
      mappedAt,
    },
    update: {
      displayTitle: requestedTitle,
      subjectName,
      payrollPlanId: plan.id,
      status: "MAPPED",
      mappedById: user?.id,
      mappedAt,
    },
    include: { payrollPlan: { select: planSelect } },
  });
  if (user) {
    await prisma.auditEvent.create({
      data: {
        id: crypto.randomUUID(),
        userId: user.id,
        action: "CLASSCARD_PAYROLL_MAPPING_SAVED",
        entityType: "ClasscardPayrollMapping",
        entityId: mapping.id,
        details: `Mapped ${requestedScope} for "${requestedTitle}" / ${subjectName || subjectExternalId} across ${matchingEvents.length} session(s) to ${plan.code}.`,
      },
    }).catch((error) => console.error("Unable to audit Classcard payroll mapping", error));
  }
  return NextResponse.json({ success: true, mapping, affectedEvents: matchingEvents.length });
}

export async function DELETE(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(req, "payroll_rules", "edit");
  if (denied) return denied;
  const user = await getSessionUserAsync(req);
  const url = new URL(req.url);
  const requestedTitle = text(url.searchParams.get("title"));
  const normalizedTitle = normalizeClasscardTitle(requestedTitle);
  const subjectExternalId = text(url.searchParams.get("subjectExternalId")) || null;
  const subjectName = text(url.searchParams.get("subjectName")) || null;
  const mentorId = text(url.searchParams.get("mentorId")) || null;
  const externalEventId = text(url.searchParams.get("externalEventId")) || null;
  const requestedScope = text(url.searchParams.get("scope")) || "TITLE_SUBJECT";
  if (!validScope(requestedScope)) {
    return NextResponse.json(
      { success: false, error: "Select a supported mapping scope." },
      { status: 400 },
    );
  }
  const key = mappingKey({
    scope: requestedScope,
    normalizedTitle,
    subjectExternalId,
    subjectName,
    mentorId,
    externalEventId,
  });
  const existing = key
    ? await prisma.classcardPayrollMapping.findUnique({ where: { mappingKey: key } })
    : null;
  if (!existing) {
    return NextResponse.json(
      { success: false, error: "No saved mapping exists for this scope." },
      { status: 404 },
    );
  }
  const mapping = await prisma.classcardPayrollMapping.update({
    where: { id: existing.id },
    data: {
      payrollPlanId: null,
      status: "UNMAPPED",
      mappedById: user?.id,
      mappedAt: new Date(),
    },
  });
  if (user) {
    await prisma.auditEvent.create({
      data: {
        id: crypto.randomUUID(),
        userId: user.id,
        action: "CLASSCARD_PAYROLL_MAPPING_UNMAPPED",
        entityType: "ClasscardPayrollMapping",
        entityId: mapping.id,
        details: `Unmapped ${requestedScope} for "${requestedTitle}" / ${subjectName || subjectExternalId}.`,
      },
    }).catch((error) => console.error("Unable to audit Classcard payroll unmapping", error));
  }
  return NextResponse.json({ success: true, mapping });
}
