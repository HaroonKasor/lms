import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { ensureDefaultOrganization } from "@/lib/server/enterprise-context";
import { writeAdminAudit } from "@/lib/server/admin-audit";
import { codedError } from "@/lib/server/api-errors";
import { cancelEnrollment, CANCELLABLE_STATUSES } from "@/lib/design-gaps/enrollment-service";

const CANCEL_ERROR_MESSAGES = {
  INVALID_ID: "รหัสการลงทะเบียนไม่ถูกต้อง",
  ENROLLMENT_NOT_FOUND: "ไม่พบการลงทะเบียน",
  FORBIDDEN: "คุณไม่มีสิทธิ์ยกเลิกการลงทะเบียนนี้",
  ENROLLMENT_ALREADY_CANCELLED: "การลงทะเบียนนี้ถูกยกเลิกไปแล้ว",
  ENROLLMENT_COMPLETED: "เรียนจบหลักสูตรนี้แล้ว ยกเลิกการลงทะเบียนไม่ได้",
  INVALID_ENROLLMENT_STATUS: "สถานะการลงทะเบียนนี้ยกเลิกไม่ได้",
  INTERNAL_ERROR: "ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง",
};

function statusConflictCode(status) {
  if (status === "cancelled") return "ENROLLMENT_ALREADY_CANCELLED";
  if (status === "completed") return "ENROLLMENT_COMPLETED";
  return "INVALID_ENROLLMENT_STATUS";
}

class CancelConflict extends Error {
  constructor(code) {
    super(code);
    this.code = code;
  }
}

/**
 * POST /api/enrollments/:id/cancel — the caller cancels (or withdraws) their
 * own enrolment; admins may cancel any. Clears progress, keeps certificates.
 * Only enrolled / in_progress / pending enrolments can be cancelled.
 */
export async function POST(request, { params }) {
  const { session, response } = await requireSession(request);
  if (response) return response;
  const rawId = String((await params).id || "");
  if (!/^\d{1,19}$/.test(rawId) || BigInt(rawId) <= 0n || BigInt(rawId) > 18446744073709551615n) {
    return codedError(400, "INVALID_ID", CANCEL_ERROR_MESSAGES.INVALID_ID, "id");
  }
  const enrollmentId = BigInt(rawId);
  try {
    const organizationId = await ensureDefaultOrganization();
    const enrollment = await prisma.enrollment.findFirst({
      where: { id: enrollmentId, organization_id: organizationId },
      select: { id: true, userId: true, courseId: true, status: true },
    });
    if (!enrollment) return codedError(404, "ENROLLMENT_NOT_FOUND", CANCEL_ERROR_MESSAGES.ENROLLMENT_NOT_FOUND);
    if (!session.isAdmin && Number(enrollment.userId) !== Number(session.uid)) {
      return codedError(403, "FORBIDDEN", CANCEL_ERROR_MESSAGES.FORBIDDEN);
    }
    if (!CANCELLABLE_STATUSES.includes(enrollment.status)) {
      const code = statusConflictCode(enrollment.status);
      return codedError(409, code, CANCEL_ERROR_MESSAGES[code]);
    }
    const cancelled = await prisma.$transaction(async (tx) => {
      // Claim the row first: the conditional update locks it, so of two
      // concurrent cancels only one passes and the other gets a 409.
      const claimed = await tx.enrollment.updateMany({
        where: { id: enrollment.id, status: { in: CANCELLABLE_STATUSES } },
        data: { status: "cancelled" },
      });
      if (claimed.count !== 1) throw new CancelConflict("ENROLLMENT_ALREADY_CANCELLED");
      return cancelEnrollment(tx, enrollment);
    });
    await writeAdminAudit({
      organizationId,
      actorUserId: session.uid,
      action: "CANCEL",
      entity: "ENROLLMENT",
      entityId: enrollment.id,
      message: "Cancelled enrollment and cleared learner activity",
      request: {
        path: `/api/enrollments/${enrollment.id}/cancel`,
        method: "POST",
      },
    }).catch(() => console.error("[enrollments/cancel] audit write failed"));
    return NextResponse.json({
      success: true,
      enrollment: {
        id: Number(cancelled.id),
        courseId: Number(cancelled.courseId),
        status: cancelled.status,
        progressPercent: Number(cancelled.progressPercent ?? 0),
      },
    });
  } catch (error) {
    if (error instanceof CancelConflict) return codedError(409, error.code, CANCEL_ERROR_MESSAGES[error.code]);
    console.error("[enrollments/cancel] failed", { name: error?.name, code: error?.code });
    return codedError(500, "INTERNAL_ERROR", CANCEL_ERROR_MESSAGES.INTERNAL_ERROR);
  }
}
