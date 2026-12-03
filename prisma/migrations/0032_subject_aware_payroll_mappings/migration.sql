DO $$ BEGIN
  CREATE TYPE "ClasscardPayrollMappingScope" AS ENUM (
    'TITLE_SUBJECT',
    'TITLE_SUBJECT_MENTOR',
    'EVENT'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS "ClasscardPayrollMapping" (
  "id" TEXT NOT NULL,
  "mappingKey" TEXT NOT NULL,
  "scope" "ClasscardPayrollMappingScope" NOT NULL,
  "normalizedTitle" TEXT,
  "displayTitle" TEXT,
  "subjectExternalId" TEXT,
  "subjectName" TEXT,
  "mentorId" TEXT,
  "externalEventId" TEXT,
  "payrollPlanId" TEXT,
  "status" "ClasscardClassMappingStatus" NOT NULL DEFAULT 'UNMAPPED',
  "mappedById" TEXT,
  "mappedAt" TIMESTAMP(3),
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ClasscardPayrollMapping_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX IF NOT EXISTS "ClasscardPayrollMapping_mappingKey_key"
  ON "ClasscardPayrollMapping"("mappingKey");
CREATE INDEX IF NOT EXISTS "ClasscardPayrollMapping_title_subject_idx"
  ON "ClasscardPayrollMapping"("normalizedTitle", "subjectExternalId");
CREATE INDEX IF NOT EXISTS "ClasscardPayrollMapping_mentorId_idx"
  ON "ClasscardPayrollMapping"("mentorId");
CREATE INDEX IF NOT EXISTS "ClasscardPayrollMapping_externalEventId_idx"
  ON "ClasscardPayrollMapping"("externalEventId");
CREATE INDEX IF NOT EXISTS "ClasscardPayrollMapping_payrollPlanId_idx"
  ON "ClasscardPayrollMapping"("payrollPlanId");
CREATE INDEX IF NOT EXISTS "ClasscardPayrollMapping_status_idx"
  ON "ClasscardPayrollMapping"("status");
CREATE INDEX IF NOT EXISTS "ClasscardEvent_titleKey_subjectExternalId_idx"
  ON "ClasscardEvent"("titleKey", "subjectExternalId");

DO $$ BEGIN
  ALTER TABLE "ClasscardPayrollMapping"
    ADD CONSTRAINT "ClasscardPayrollMapping_mentorId_fkey"
    FOREIGN KEY ("mentorId") REFERENCES "Mentor"("id") ON DELETE CASCADE ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "ClasscardPayrollMapping"
    ADD CONSTRAINT "ClasscardPayrollMapping_payrollPlanId_fkey"
    FOREIGN KEY ("payrollPlanId") REFERENCES "PayrollPlan"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  ALTER TABLE "ClasscardPayrollMapping"
    ADD CONSTRAINT "ClasscardPayrollMapping_mappedById_fkey"
    FOREIGN KEY ("mappedById") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- Preserve the existing title plan for titles whose fetched events have one
-- stable Classcard subject. Session-range and Class ID changes remain irrelevant.
WITH single_subject_titles AS (
  SELECT
    tm."id" AS "legacyId",
    tm."normalizedTitle",
    tm."displayTitle",
    tm."payrollPlanId",
    tm."status",
    tm."mappedById",
    tm."mappedAt",
    MIN(ce."subjectExternalId") AS "subjectExternalId",
    MIN(ce."subjectName") AS "subjectName"
  FROM "ClasscardTitleMapping" tm
  JOIN "ClasscardEvent" ce ON ce."titleKey" = tm."normalizedTitle"
  WHERE tm."status" = 'MAPPED'
    AND tm."payrollPlanId" IS NOT NULL
    AND ce."subjectExternalId" IS NOT NULL
    AND BTRIM(ce."subjectExternalId") <> ''
  GROUP BY
    tm."id",
    tm."normalizedTitle",
    tm."displayTitle",
    tm."payrollPlanId",
    tm."status",
    tm."mappedById",
    tm."mappedAt"
  HAVING COUNT(DISTINCT ce."subjectExternalId") = 1
)
INSERT INTO "ClasscardPayrollMapping" (
  "id",
  "mappingKey",
  "scope",
  "normalizedTitle",
  "displayTitle",
  "subjectExternalId",
  "subjectName",
  "payrollPlanId",
  "status",
  "mappedById",
  "mappedAt",
  "updatedAt"
)
SELECT
  'subject-map-' || MD5("normalizedTitle" || '|' || "subjectExternalId"),
  'TITLE_SUBJECT|' || "normalizedTitle" || '|' || "subjectExternalId",
  'TITLE_SUBJECT'::"ClasscardPayrollMappingScope",
  "normalizedTitle",
  "displayTitle",
  "subjectExternalId",
  "subjectName",
  "payrollPlanId",
  "status",
  "mappedById",
  "mappedAt",
  CURRENT_TIMESTAMP
FROM single_subject_titles
ON CONFLICT ("mappingKey") DO NOTHING;

-- A title-level fallback is financially unsafe when the title contains more
-- than one subject (for example trial and recurring sessions). Require review.
UPDATE "ClasscardTitleMapping" tm
SET
  "status" = 'NEEDS_REVIEW',
  "updatedAt" = CURRENT_TIMESTAMP
WHERE tm."status" = 'MAPPED'
  AND tm."normalizedTitle" IN (
    SELECT ce."titleKey"
    FROM "ClasscardEvent" ce
    WHERE ce."titleKey" IS NOT NULL
      AND ce."subjectExternalId" IS NOT NULL
      AND BTRIM(ce."subjectExternalId") <> ''
    GROUP BY ce."titleKey"
    HAVING COUNT(DISTINCT ce."subjectExternalId") > 1
  );
