import { NextResponse } from "next/server";
import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { readJsonBody } from "@/lib/server/request-validation";
import { ensureDefaultOrganization } from "@/lib/server/enterprise-context";
import { codedError } from "@/lib/server/api-errors";
import { plainReason } from "@/lib/server/plain-text";
import { writeAdminAudit } from "@/lib/server/admin-audit";
import { enrollmentTransition } from "@/lib/design-gaps/enrollment";
import { approveRoundEnrollment } from "@/lib/course-authoring/service";

const BODY_KEYS = new Set(["ids", "status", "reason"]);
const ADMIN_TARGETS = new Set(["enrolled", "rejected", "suspended"]);
// The owning instructor may approve or reject requests in their own rounds (4c item 4).
const INSTRUCTOR_TARGETS = new Set(["enrolled", "rejected"]);
const AUDIT_ACTION = { enrolled: "APPROVE", rejected: "REJECT", suspended: "SUSPEND" };

/**
 * PATCH /api/admin/enrollments/status { ids: number[1..200], status, reason? }
 * Approves (status "enrolled"), rejects or suspends enrolments. Every change
 * is audited; `reason` (≤ 500 characters) is stored on the enrolment and
 * shown to the learner. All ids must be in the caller's scope or nothing is
 * changed (404).
 */
export async function PATCH(request) {
  const { session, response } = await requireSession(request, { requireAdmin: true, allowInstructor: true });
  if (response) return response;
  const { data: body, response: invalid } = await readJsonBody(request);
  if (invalid) return invalid;
  for (const key of Object.keys(body)) {
    if (!BODY_KEYS.has(key)) return codedError(400, "UNKNOWN_FIELD", "ส่งข้อมูลที่ไม่รองรับมาด้วย", key);
  }
  const ids = Array.isArray(body.ids) && body.ids.every((id) => Number.isSafeInteger(id) && id > 0)
    ? [...new Set(body.ids)]
    : null;
  if (!ids || ids.length === 0 || ids.length > 200) {
    return codedError(400, "INVALID_IDS", "ต้องระบุรหัสการลงทะเบียน 1–200 รายการ", "ids");
  }
  const target = typeof body.status === "string" ? body.status.toLowerCase() : "";
  const allowed = session.isAdmin ? ADMIN_TARGETS : INSTRUCTOR_TARGETS;
  if (!allowed.has(target)) return codedError(400, "INVALID_STATUS", "สถานะที่ต้องการไม่ถูกต้อง", "status");
  // Plain text, control characters stripped, ≤ 500 (QA round 3 N14).
  const parsedReason = plainReason(body.reason);
  if (parsedReason.error) return codedError(400, "INVALID_REASON", "เหตุผลต้องเป็นข้อความไม่เกิน 500 ตัวอักษร", "reason");
  const reason = parsedReason.value;

  const organizationId = await ensureDefaultOrganization();
  const rows = await prisma.enrollment.findMany({
    where: {
      id: { in: ids },
      organization_id: organizationId,
      ...(session.isAdmin ? {} : { courses: { createdById: session.uid } }),
    },
    include: { cohorts: true },
  });
  if (rows.length !== ids.length) {
    return codedError(404, "ENROLLMENT_NOT_FOUND", "ไม่พบการลงทะเบียนบางรายการ หรือไม่อยู่ในหลักสูตรของคุณ", "ids");
  }
  const evaluated = rows.map((row) => ({ row, status: enrollmentTransition(row.status, target) }));
  const updates = evaluated.filter((item) => item.status && (session.isAdmin || item.row.status === "pending"));
  const skipped = evaluated
    .filter((item) => !updates.some((update) => update.row.id === item.row.id))
    .map(({ row, status }) => ({
      id: Number(row.id),
      from: String(row.status),
      reason: !status ? 'INVALID_TRANSITION' : 'INSTRUCTOR_PENDING_ONLY',
    }));

  await prisma.$transaction(async (tx) => {
    for (const { row, status } of updates) {
      if (row.status === "pending" && status === "enrolled" && row.cohorts) {
        await approveRoundEnrollment(tx, row);
      } else {
        await tx.enrollment.update({ where: { id: row.id }, data: { status } });
      }
      await tx.$executeRaw`UPDATE enrollments SET status_reason = ${reason} WHERE id = ${row.id}`;
    }
  });
  for (const { row, status } of updates) {
    await writeAdminAudit({
      organizationId,
      actorUserId: session.uid,
      action: AUDIT_ACTION[status] || "UPDATE",
      entity: "ENROLLMENT",
      entityId: Number(row.id),
      message: `Enrollment ${row.status} → ${status}`,
      details: { from: row.status, to: status, reason, learnerId: Number(row.userId), courseId: Number(row.courseId), roundId: row.cohort_id ? Number(row.cohort_id) : null },
    }).catch(() => console.error("[admin/enrollments/status] audit write failed"));
  }
  return NextResponse.json({ success: true, updated: updates.length, skipped });
}
