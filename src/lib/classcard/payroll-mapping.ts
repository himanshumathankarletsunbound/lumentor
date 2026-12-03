export type ClasscardPayrollMappingScope =
  | "TITLE_SUBJECT"
  | "TITLE_SUBJECT_MENTOR"
  | "EVENT";

export type PayrollMappingPlan = {
  id: string;
  name: string;
  code?: string;
};

export type PayrollMappingRule = {
  id: string;
  mappingKey: string;
  scope: ClasscardPayrollMappingScope;
  payrollPlanId: string | null;
  status: "MAPPED" | "UNMAPPED" | "NEEDS_REVIEW";
  payrollPlan: PayrollMappingPlan | null;
};

export type LegacyTitleMapping = {
  id: string;
  normalizedTitle: string;
  payrollPlanId: string | null;
  status: "MAPPED" | "UNMAPPED" | "NEEDS_REVIEW";
  payrollPlan: PayrollMappingPlan | null;
};

export type PayrollMappingResolution = {
  payrollPlanId: string;
  payrollPlan: PayrollMappingPlan;
  ruleId: string;
  scope: ClasscardPayrollMappingScope | "LEGACY_TITLE";
  reason: string;
};

export function normalizeClasscardTitle(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
}

export function subjectMappingKey(
  subjectExternalId?: string | null,
  subjectName?: string | null,
): string {
  const externalId = String(subjectExternalId || "").trim();
  if (externalId) return externalId;
  const name = normalizeClasscardTitle(String(subjectName || ""));
  return name ? `name:${name}` : "";
}

export function titleSubjectMappingKey(
  normalizedTitle: string,
  subjectExternalId?: string | null,
  subjectName?: string | null,
): string {
  const subject = subjectMappingKey(subjectExternalId, subjectName);
  return subject ? `TITLE_SUBJECT|${normalizedTitle}|${subject}` : "";
}

export function titleSubjectMentorMappingKey(
  normalizedTitle: string,
  subjectExternalId: string | null | undefined,
  subjectName: string | null | undefined,
  mentorId: string,
): string {
  const subjectKey = titleSubjectMappingKey(
    normalizedTitle,
    subjectExternalId,
    subjectName,
  );
  return subjectKey && mentorId
    ? `TITLE_SUBJECT_MENTOR|${normalizedTitle}|${subjectMappingKey(subjectExternalId, subjectName)}|${mentorId}`
    : "";
}

export function eventPayrollMappingKey(externalEventId: string): string {
  const eventId = externalEventId.trim();
  return eventId ? `EVENT|${eventId}` : "";
}

export function buildPayrollMappingIndex(
  rules: PayrollMappingRule[],
  legacyTitleMappings: LegacyTitleMapping[],
) {
  const activeRules = new Map(
    rules
      .filter(
        (rule) =>
          rule.status === "MAPPED" &&
          Boolean(rule.payrollPlanId) &&
          Boolean(rule.payrollPlan),
      )
      .map((rule) => [rule.mappingKey, rule]),
  );
  const activeLegacyTitles = new Map(
    legacyTitleMappings
      .filter(
        (mapping) =>
          mapping.status === "MAPPED" &&
          Boolean(mapping.payrollPlanId) &&
          Boolean(mapping.payrollPlan),
      )
      .map((mapping) => [mapping.normalizedTitle, mapping]),
  );

  return {
    resolve(input: {
      externalEventId?: string | null;
      title?: string | null;
      titleKey?: string | null;
      subjectExternalId?: string | null;
      subjectName?: string | null;
      mentorId?: string | null;
    }): PayrollMappingResolution | undefined {
      const normalizedTitle =
        input.titleKey || normalizeClasscardTitle(input.title || "");
      const keys = [
        input.externalEventId
          ? eventPayrollMappingKey(input.externalEventId)
          : "",
        input.mentorId
          ? titleSubjectMentorMappingKey(
              normalizedTitle,
              input.subjectExternalId,
              input.subjectName,
              input.mentorId,
            )
          : "",
        titleSubjectMappingKey(
          normalizedTitle,
          input.subjectExternalId,
          input.subjectName,
        ),
      ].filter(Boolean);
      for (const key of keys) {
        const rule = activeRules.get(key);
        if (!rule?.payrollPlan || !rule.payrollPlanId) continue;
        return {
          payrollPlanId: rule.payrollPlanId,
          payrollPlan: rule.payrollPlan,
          ruleId: rule.id,
          scope: rule.scope,
          reason:
            rule.scope === "EVENT"
              ? "Matched an event-specific payroll override."
              : rule.scope === "TITLE_SUBJECT_MENTOR"
                ? "Matched the Classcard title, subject, and assigned mentor."
                : "Matched the Classcard title and subject.",
        };
      }
      const legacy = activeLegacyTitles.get(normalizedTitle);
      if (!legacy?.payrollPlan || !legacy.payrollPlanId) return undefined;
      return {
        payrollPlanId: legacy.payrollPlanId,
        payrollPlan: legacy.payrollPlan,
        ruleId: legacy.id,
        scope: "LEGACY_TITLE",
        reason: "Used the legacy title-only fallback because no specific rule matched.",
      };
    },
  };
}
