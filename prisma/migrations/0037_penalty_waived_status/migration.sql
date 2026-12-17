-- Add WAIVED status to PenaltyStatus enum and waive-off tracking columns on Penalty
ALTER TYPE "PenaltyStatus" ADD VALUE IF NOT EXISTS 'WAIVED';

ALTER TABLE "Penalty"
ADD COLUMN IF NOT EXISTS "waivedBy" TEXT,
ADD COLUMN IF NOT EXISTS "waivedAt" TIMESTAMP(3),
ADD COLUMN IF NOT EXISTS "waiveReason" TEXT;
