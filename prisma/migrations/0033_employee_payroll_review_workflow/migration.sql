ALTER TABLE "EmployeePayrollBatch"
  ADD COLUMN IF NOT EXISTS "reviewNote" TEXT,
  ADD COLUMN IF NOT EXISTS "reviewedAt" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "reviewedBy" TEXT;

CREATE INDEX IF NOT EXISTS "EmployeePayrollBatch_status_updatedAt_idx"
  ON "EmployeePayrollBatch"("status", "updatedAt" DESC);
