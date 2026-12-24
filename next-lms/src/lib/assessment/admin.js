import prisma from '@/lib/prisma';
import { codedError } from '@/lib/server/api-errors';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';

const LEVELS = new Set(['beginner', 'intermediate', 'advanced']);

/** Require an administrator for an assessment-management request. */
export async function requireAssessmentAdmin(request) {
    try {
        return await requireSession(request, { requireAdmin: true });
    } catch (error) {
        console.error('[assessment] authorization failed', { name: error?.name, code: error?.code });
        return { session: null, response: codedError(500, 'INTERNAL_ERROR', 'เกิดข้อผิดพลาดในระบบ') };
    }
}

/** Parse a route parameter as a positive integer. */
export function parseAssessmentParam(value) {
    if (typeof value !== 'number' && (typeof value !== 'string' || !/^\d+$/.test(value))) return null;
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : null;
}

/** Return a consistent malformed-request response. */
export function assessmentBadRequest(message) {
    return codedError(400, 'INVALID_ASSESSMENT_FIELDS', message);
}

/** Coded parent error shared by every assessment sub-resource route. */
export function assessmentNotFound() {
    return codedError(404, 'ASSESSMENT_NOT_FOUND', 'ไม่พบแบบประเมิน');
}

export function assessmentChildNotFound() {
    return codedError(404, 'NOT_FOUND', 'ไม่พบข้อมูลที่เกี่ยวข้องกับแบบประเมิน');
}

/** Keep Prisma errors inside the server, including races after existence checks. */
export function withAssessmentErrors(handler) {
    return async (request, context) => {
        try {
            return await handler(request, context);
        } catch (error) {
            if (error?.code === 'P2002') {
                // Preserve the assessment validation contract for duplicate slugs and rules.
                return assessmentBadRequest('ข้อมูลแบบประเมินนี้มีอยู่แล้ว');
            }
            if (error?.code === 'P2003' || error?.code === 'P2025') {
                const id = parseAssessmentParam((await context?.params)?.id);
                // The parent can disappear after the initial check. If it remains,
                // the missing record is a child or another referenced record.
                try {
                    if (id && !await assessmentExists(id, prisma)) return assessmentNotFound();
                } catch (lookupError) {
                    console.error('[assessment] error lookup failed', { name: lookupError?.name, code: lookupError?.code });
                    return codedError(500, 'INTERNAL_ERROR', 'เกิดข้อผิดพลาดในระบบ');
                }
                if (error.code === 'P2003' && request.method === 'DELETE') {
                    return codedError(409, 'ASSESSMENT_IN_USE', 'ไม่สามารถลบข้อมูลที่ยังถูกใช้งานอยู่');
                }
                return assessmentChildNotFound();
            }
            console.error('[assessment] request failed', { name: error?.name, code: error?.code });
            return codedError(500, 'INTERNAL_ERROR', 'เกิดข้อผิดพลาดในระบบ');
        }
    };
}

export async function assessmentExists(assessmentId, db) {
    return Boolean(assessmentId && await db.assessment.findUnique({ where: { id: assessmentId }, select: { id: true } }));
}

/** Check and normalize a course level accepted by assessment rules. */
export function normalizeAssessmentLevel(value) {
    const level = typeof value === 'string' ? value.trim().toLowerCase() : '';
    return LEVELS.has(level) ? level : null;
}

/** Persist an audit record without turning a completed request into an error. */
export async function auditAssessmentChange(session, action, entity, entityId, message, details = {}) {
    try {
        const organizationId = await ensureDefaultOrganization();
        await writeAdminAudit({
            organizationId,
            actorUserId: session.uid,
            actorUsername: session.user?.username || '',
            actorEmail: session.user?.email || '',
            action,
            entity,
            entityId,
            message,
            details,
            request: { path: '/api/admin/assessments' },
        });
    } catch {
        console.error('[assessment] audit write failed');
    }
}

/** Keep an admin-provided array of course IDs valid and bounded. */
export function normalizeCourseIds(value) {
    if (!Array.isArray(value) || value.length > 3) return null;
    const ids = value.map(parseAssessmentParam);
    if (ids.some((id) => !id) || new Set(ids).size !== ids.length) return null;
    return ids;
}

/** Validate fields that create or update an assessment's own metadata. */
export function normalizeAssessmentInput(body, isCreate = false) {
    const data = {};
    if (isCreate || body.slug !== undefined) {
        const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 120) return null;
        data.slug = slug;
    }
    if (isCreate || body.title !== undefined) {
        const title = typeof body.title === 'string' ? body.title.trim() : '';
        if (!title || title.length > 255) return null;
        data.title = title;
    }
    if (body.description !== undefined) {
        if (body.description !== null && typeof body.description !== 'string') return null;
        const description = body.description?.trim() || null;
        if (description && Buffer.byteLength(description, 'utf8') > 65535) return null;
        data.description = description;
    }
    if (body.estimatedMinutes !== undefined || isCreate) {
        const estimatedMinutes = body.estimatedMinutes === undefined ? 5 : body.estimatedMinutes;
        if (!Number.isInteger(estimatedMinutes) || estimatedMinutes < 1 || estimatedMinutes > 240) return null;
        data.estimatedMinutes = estimatedMinutes;
    }
    return data;
}

/** Validate a JSON number stored in a signed Prisma Int column. */
export function isAssessmentInteger(value) {
    return Number.isInteger(value) && value >= -2147483648 && value <= 2147483647;
}
