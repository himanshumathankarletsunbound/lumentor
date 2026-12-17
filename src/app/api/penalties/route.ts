import { NextRequest, NextResponse } from "next/server";
import { enforceRateLimit } from "../../../lib/rate-limit/limiter";
import {
  authorizationErrorAsync,
  getSessionUserAsync,
} from "../../../lib/auth/server";
import { ensureServerPersistence } from "../../../lib/db/server-initialization";
import { createPenalty, listPenalties } from "../../../lib/db/state-repository";
import { prisma } from "../../../lib/db/prisma";
import { normalizePenaltyCategory } from "../../../lib/payroll/penalty-category";

export async function GET(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(req, "penalties", "view");
  if (denied) return denied;
  const rateLimitError = enforceRateLimit(req, {
    limit: 60,
    windowSeconds: 60,
    identifierPrefix: "penalties-get",
  });
  if (rateLimitError) return rateLimitError;

  const searchParams = req.nextUrl.searchParams;
  const mentorId = searchParams.get("mentorId") || undefined;
  const month = searchParams.get("month") || undefined;
  const penalties = await listPenalties(mentorId);
  if (month && /^\d{4}-\d{2}$/.test(month)) {
    return NextResponse.json(
      penalties.filter((item) => item.createdAt.slice(0, 7) === month),
    );
  }
  return NextResponse.json(penalties);
}

export async function POST(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(req, "penalties", "create");
  if (denied) return denied;
  const rateLimitError = enforceRateLimit(req, {
    limit: 20,
    windowSeconds: 60,
    identifierPrefix: "penalties-post",
  });
  if (rateLimitError) return rateLimitError;

  try {
    const body = await req.json();
    const {
      mentorId,
      branchId,
      category,
      reason,
      amount,
      evidenceNote,
      approveImmediately,
      policyId,
    } = body;

    if (!reason || !amount || !mentorId || !branchId) {
      return NextResponse.json(
        { error: "Missing mandatory fields" },
        { status: 400 },
      );
    }

    const user = await getSessionUserAsync(req);
    if (approveImmediately && user?.role !== "ADMINISTRATOR") {
      return NextResponse.json(
        { error: "Only administrators can add an approved payroll deduction." },
        { status: 403 },
      );
    }
    const policy = policyId
      ? await prisma.penaltyPolicy.findUnique({ where: { id: String(policyId) } })
      : null;
    if (policyId && (!policy || !policy.isActive)) {
      return NextResponse.json(
        { error: "The selected penalty type is unavailable." },
        { status: 400 },
      );
    }
    const pen = await createPenalty({
      mentorId,
      branchId,
      category: normalizePenaltyCategory(policy?.code, category, policy?.name, reason),
      reason,
      amount: parseFloat(amount),
      evidenceNote,
      createdBy: user?.id || "system",
      classId: body.classId,
      status: approveImmediately ? "APPROVED" : body.status === "DRAFT" ? "DRAFT" : "SUBMITTED",
      approvedBy: approveImmediately ? user?.id : undefined,
      approvedAt: approveImmediately ? new Date() : undefined,
    });
    return NextResponse.json(pen);
  } catch (err: unknown) {
    const errorMsg = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ error: errorMsg }, { status: 500 });
  }
}

/** A payroll deduction is financial history, so removal is a reversal, not a destructive delete. */
export async function DELETE(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(req, "penalties", "approve");
  if (denied) return denied;
  const rateLimitError = enforceRateLimit(req, {
    limit: 15,
    windowSeconds: 60,
    identifierPrefix: "penalties-reverse",
  });
  if (rateLimitError) return rateLimitError;

  try {
    const { searchParams } = new URL(req.url);
    const id = searchParams.get("id");
    const reason =
      searchParams.get("reason")?.trim() || "Removed during payroll review";
    if (!id)
      return NextResponse.json(
        { error: "Penalty ID is required." },
        { status: 400 },
      );
    const user = await getSessionUserAsync(req);
    if (!user)
      return NextResponse.json(
        { error: "Authentication is required." },
        { status: 401 },
      );
    const penalty = await prisma.$transaction(async (transaction) => {
      const item = await transaction.penalty.findUnique({ where: { id } });
      if (!item) throw new Error("Penalty was not found.");
      if (item.status !== "APPROVED")
        throw new Error(
          "Only an approved, unapplied penalty can be removed from this payout review.",
        );
      if (item.appliedPayrollBatchId)
        throw new Error(
          "This penalty is already part of a finalized payout and cannot be reversed here.",
        );
      await transaction.penalty.update({
        where: { id },
        data: {
          status: "REVERSED",
          reversedBy: user.id,
          reversedAt: new Date(),
          reversalReason: reason,
        },
      });
      await transaction.auditEvent.create({
        data: {
          userId: user.id,
          action: "PAYROLL_PENALTY_REVERSED",
          entityType: "Penalty",
          entityId: id,
          details: `Reversed approved penalty before payroll finalization: ${reason}`,
        },
      });
      return item;
    });
    return NextResponse.json({ success: true, id: penalty.id });
  } catch (err: unknown) {
    return NextResponse.json(
      {
        error:
          err instanceof Error ? err.message : "Unable to reverse penalty.",
      },
      { status: 400 },
    );
  }
}

export async function PATCH(req: NextRequest) {
  await ensureServerPersistence();
  const rateLimitError = enforceRateLimit(req, {
    limit: 30,
    windowSeconds: 60,
    identifierPrefix: "penalties-patch",
  });
  if (rateLimitError) return rateLimitError;

  try {
    const body = await req.json();
    const { id, action, reason } = body as {
      id?: string;
      action?: "WAIVE" | "SUBMIT" | "APPROVE" | "REJECT" | "REVERSE";
      reason?: string;
    };

    if (!id || !action) {
      return NextResponse.json(
        { error: "Penalty id and action are required." },
        { status: 400 },
      );
    }

    const user = await getSessionUserAsync(req);
    if (!user) {
      return NextResponse.json(
        { error: "Authentication is required." },
        { status: 401 },
      );
    }

    if (action === "WAIVE") {
      if (user.role !== "ADMINISTRATOR") {
        return NextResponse.json(
          { error: "Only administrators can waive off penalties." },
          { status: 403 },
        );
      }
      const waiveReason = reason?.trim() || "Waived off by administrator";
      const updated = await prisma.$transaction(async (transaction) => {
        const item = await transaction.penalty.findUnique({ where: { id } });
        if (!item) throw new Error("Penalty was not found.");
        if (item.status === "APPLIED" || item.appliedPayrollBatchId) {
          throw new Error(
            "This penalty is already applied to a finalized payroll batch and cannot be waived.",
          );
        }
        if (item.status === "WAIVED") {
          throw new Error("Penalty is already waived.");
        }
        const row = await transaction.penalty.update({
          where: { id },
          data: {
            status: "WAIVED",
            waivedBy: user.name || user.id,
            waivedAt: new Date(),
            waiveReason,
          },
          include: { mentor: true, branch: true },
        });
        await transaction.auditEvent.create({
          data: {
            userId: user.id,
            action: "PENALTY_WAIVED",
            entityType: "Penalty",
            entityId: id,
            details: `Waived off penalty ${id} (${Number(item.amount).toFixed(2)}) for mentor ${row.mentor.firstName} ${row.mentor.lastName}: ${waiveReason}`,
          },
        });
        return row;
      });
      const mapped = (await listPenalties()).find((p) => p.id === updated.id);
      return NextResponse.json({ success: true, penalty: mapped });
    }

    if (action === "SUBMIT") {
      const denied = await authorizationErrorAsync(req, "penalties", "create");
      if (denied) return denied;
      const updated = await prisma.$transaction(async (transaction) => {
        const item = await transaction.penalty.findUnique({ where: { id } });
        if (!item) throw new Error("Penalty was not found.");
        if (item.status !== "DRAFT") {
          throw new Error("Only draft penalties can be submitted.");
        }
        const row = await transaction.penalty.update({
          where: { id },
          data: { status: "SUBMITTED" },
          include: { mentor: true, branch: true },
        });
        await transaction.auditEvent.create({
          data: {
            userId: user.id,
            action: "PENALTY_SUBMITTED",
            entityType: "Penalty",
            entityId: id,
            details: `Submitted draft penalty ${id} for review.`,
          },
        });
        return row;
      });
      const mapped = (await listPenalties()).find((p) => p.id === updated.id);
      return NextResponse.json({ success: true, penalty: mapped });
    }

    const denied = await authorizationErrorAsync(req, "penalties", "approve");
    if (denied) return denied;

    if (action === "APPROVE" || action === "REJECT") {
      const updated = await prisma.$transaction(async (transaction) => {
        const item = await transaction.penalty.findUnique({ where: { id } });
        if (!item) throw new Error("Penalty was not found.");
        if (item.createdBy === user.id) {
          throw new Error(
            "Anti-self-approval rule: You cannot approve or reject your own submitted penalty.",
          );
        }
        if (item.status !== "SUBMITTED") {
          throw new Error(`Cannot ${action.toLowerCase()} penalty in ${item.status} status.`);
        }
        const row = await transaction.penalty.update({
          where: { id },
          data:
            action === "APPROVE"
              ? {
                  status: "APPROVED",
                  approvedBy: user.id,
                  approvedAt: new Date(),
                }
              : {
                  status: "REJECTED",
                  approvedBy: user.id,
                  approvedAt: new Date(),
                  rejectionReason: reason?.trim() || "Rejected by administrator",
                },
          include: { mentor: true, branch: true },
        });
        await transaction.auditEvent.create({
          data: {
            userId: user.id,
            action: action === "APPROVE" ? "PENALTY_APPROVED" : "PENALTY_REJECTED",
            entityType: "Penalty",
            entityId: id,
            details:
              action === "APPROVE"
                ? `Approved penalty ${id}`
                : `Rejected penalty ${id}: ${reason?.trim() || "Rejected"}`,
          },
        });
        return row;
      });
      const mapped = (await listPenalties()).find((p) => p.id === updated.id);
      return NextResponse.json({ success: true, penalty: mapped });
    }

    if (action === "REVERSE") {
      const updated = await prisma.$transaction(async (transaction) => {
        const item = await transaction.penalty.findUnique({ where: { id } });
        if (!item) throw new Error("Penalty was not found.");
        if (item.status !== "APPROVED") {
          throw new Error("Only approved unapplied penalties can be reversed.");
        }
        if (item.appliedPayrollBatchId) {
          throw new Error("Applied penalties cannot be reversed.");
        }
        const row = await transaction.penalty.update({
          where: { id },
          data: {
            status: "REVERSED",
            reversedBy: user.id,
            reversedAt: new Date(),
            reversalReason: reason?.trim() || "Reversed by administrator",
          },
          include: { mentor: true, branch: true },
        });
        await transaction.auditEvent.create({
          data: {
            userId: user.id,
            action: "PENALTY_REVERSED",
            entityType: "Penalty",
            entityId: id,
            details: `Reversed penalty ${id}: ${reason?.trim() || "Reversed"}`,
          },
        });
        return row;
      });
      const mapped = (await listPenalties()).find((p) => p.id === updated.id);
      return NextResponse.json({ success: true, penalty: mapped });
    }

    return NextResponse.json({ error: "Unsupported action." }, { status: 400 });
  } catch (err: unknown) {
    const message = err instanceof Error ? err.message : "Unable to update penalty.";
    const status = message.includes("Anti-self-approval") ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
