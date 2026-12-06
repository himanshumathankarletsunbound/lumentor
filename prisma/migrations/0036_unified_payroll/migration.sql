CREATE TABLE "UnifiedPayrollBatch" (
    "id" TEXT NOT NULL,
    "month" TEXT NOT NULL,
    "status" "PayrollBatchStatus" NOT NULL DEFAULT 'DRAFT',
    "submittedAt" TIMESTAMP(3),
    "approvedAt" TIMESTAMP(3),
    "approvedBy" TEXT,
    "reviewNote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "UnifiedPayrollBatch_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "UnifiedPayrollLine" (
    "id" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "personKey" TEXT NOT NULL,
    "employeeId" TEXT,
    "mentorId" TEXT,
    "employeeSalary" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "mentorTeachingPayout" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "bonusAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "penaltyAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "tdsAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "grossPayable" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "netPayable" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "calculationDetails" JSONB NOT NULL,
    CONSTRAINT "UnifiedPayrollLine_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "UnifiedPayrollBatch_month_key" ON "UnifiedPayrollBatch"("month");
CREATE INDEX "UnifiedPayrollBatch_status_updatedAt_idx" ON "UnifiedPayrollBatch"("status", "updatedAt");
CREATE UNIQUE INDEX "UnifiedPayrollLine_batchId_personKey_key" ON "UnifiedPayrollLine"("batchId", "personKey");
CREATE INDEX "UnifiedPayrollLine_employeeId_idx" ON "UnifiedPayrollLine"("employeeId");
CREATE INDEX "UnifiedPayrollLine_mentorId_idx" ON "UnifiedPayrollLine"("mentorId");
ALTER TABLE "UnifiedPayrollLine" ADD CONSTRAINT "UnifiedPayrollLine_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "UnifiedPayrollBatch"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "UnifiedPayrollLine" ADD CONSTRAINT "UnifiedPayrollLine_employeeId_fkey" FOREIGN KEY ("employeeId") REFERENCES "Employee"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "UnifiedPayrollLine" ADD CONSTRAINT "UnifiedPayrollLine_mentorId_fkey" FOREIGN KEY ("mentorId") REFERENCES "Mentor"("id") ON DELETE SET NULL ON UPDATE CASCADE;
