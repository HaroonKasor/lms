import { NextResponse } from 'next/server';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';

const LEVELS = new Set(['beginner', 'intermediate', 'advanced']);

/** Require an administrator for an assessment-management request. */
export async function requireAssessmentAdmin(request) {
    const auth = await requireSession(request, { requireAdmin: true });
    if (auth.response) return auth;
    return auth;
}

/** Parse a route parameter as a positive integer. */
export function parseAssessmentParam(value) {
    const number = Number(value);
    return Number.isSafeInteger(number) && number > 0 ? number : null;
}

/** Return a consistent malformed-request response. */
export function assessmentBadRequest(message) {
    return NextResponse.json({ error: message }, { status: 400 });
}

/** Coded parent error shared by every assessment sub-resource route. */
export function assessmentNotFound() {
    return NextResponse.json({ code: 'ASSESSMENT_NOT_FOUND', error: 'ไม่พบแบบประเมิน' }, { status: 404 });
}

export async function assessmentExists(assessmentId, db) {
    return Boolean(assessmentId && await db.assessment.findUnique({ where: { id: assessmentId }, select: { id: true } }));
}

/** Check and normalize a course level accepted by assessment rules. */
export function normalizeAssessmentLevel(value) {
    const level = String(value || '').trim().toLowerCase();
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
    } catch (error) {
        console.error('[assessment] audit write failed', error);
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
        const slug = String(body.slug || '').trim().toLowerCase();
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || slug.length > 120) return null;
        data.slug = slug;
    }
    if (isCreate || body.title !== undefined) {
        const title = String(body.title || '').trim();
        if (!title || title.length > 255) return null;
        data.title = title;
    }
    if (body.description !== undefined) data.description = String(body.description || '').trim() || null;
    if (body.estimatedMinutes !== undefined || isCreate) {
        const estimatedMinutes = Number(body.estimatedMinutes ?? 5);
        if (!Number.isInteger(estimatedMinutes) || estimatedMinutes < 1 || estimatedMinutes > 240) return null;
        data.estimatedMinutes = estimatedMinutes;
    }
    return data;
}
