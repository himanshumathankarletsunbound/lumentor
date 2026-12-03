import { NextRequest, NextResponse } from "next/server";
import { authorizationErrorAsync, getSessionUserAsync } from "../../../../lib/auth/server";
import { prisma } from "../../../../lib/db/prisma";
import { ensureServerPersistence } from "../../../../lib/db/server-initialization";

export async function GET(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(req, "settings", "view");
  if (denied) return denied;
  const archivedCount = await prisma.employee.count({ where: { status: "INACTIVE" } });
  return NextResponse.json({ success: true, archivedCount });
}

export async function DELETE(req: NextRequest) {
  await ensureServerPersistence();
  const denied = await authorizationErrorAsync(req, "settings", "manage_settings");
  if (denied) return denied;
  const actor = await getSessionUserAsync(req);
  const archived = await prisma.employee.findMany({
    where: { status: "INACTIVE" },
    select: { id: true, firstName: true, lastName: true, employeeCode: true },
  });
  if (!archived.length) {
    return NextResponse.json({ success: true, deletedCount: 0, message: "There are no archived employees to delete." });
  }
  await prisma.$transaction(async (transaction) => {
    await transaction.employee.deleteMany({ where: { status: "INACTIVE" } });
    if (actor) {
      await transaction.auditEvent.create({
        data: {
          userId: actor.id,
          action: "ARCHIVED_EMPLOYEES_PURGED",
          entityType: "Employee",
          entityId: "archived-employees",
          details: `Permanently deleted ${archived.length} archived employee record(s): ${archived.map((employee) => `${employee.firstName} ${employee.lastName} (${employee.employeeCode})`).join(", ")}. Linked historical employee records were deleted by database cascade; linked platform users were retained.`,
        },
      });
    }
  });
  return NextResponse.json({
    success: true,
    deletedCount: archived.length,
    message: `${archived.length} archived employee record(s) were permanently deleted.`,
  });
}
