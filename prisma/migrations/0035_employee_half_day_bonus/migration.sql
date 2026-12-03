ALTER TABLE "EmployeeMonthlyAttendance" ADD COLUMN "halfDays" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "EmployeePayrollLine" ADD COLUMN "halfDays" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "EmployeePayrollLine" ADD COLUMN "bonusAmount" DECIMAL(12,2) NOT NULL DEFAULT 0;
ALTER TABLE "EmployeePayrollLine" ALTER COLUMN "leaveDays" TYPE DECIMAL(6,2) USING "leaveDays"::numeric;
