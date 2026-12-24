import prisma from '@/lib/prisma';
import { codedError, parsePositiveInt } from '@/lib/server/api-errors';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';

const MAX_EXPORT = 50000;
const exportHits = new Map();
const ATTEMPT_COLUMNS = ['attemptId', 'quizId', 'quizTitle', 'courseId', 'learnerId', 'attemptNo', 'score', 'passed', 'startedAt', 'submittedAt', 'timedOut', 'questionCount', 'bankQuestionCount'];
const REPORT_COLUMNS = {
    'learner-status': ['enrollmentId', 'learnerId', 'learnerName', 'courseId', 'courseTitle', 'status', 'progressPercent', 'completedAt', 'enrolledAt', 'completedSections'],
    'examination-score': ATTEMPT_COLUMNS,
    'attempt-history': ATTEMPT_COLUMNS,
    certificates: ['id', 'status', 'issuedAt', 'verifyCode', 'recipientName', 'courseId', 'courseTitle', 'pathId', 'pathTitle'],
    lrs: ['id', 'statementId', 'verb', 'object', 'actorId', 'courseId', 'receivedAt'],
};
const text = (value) => String(value ?? '').replace(/[\r\n]+/g, ' ').trim();
const num = (value) => Number(value || 0);

export function isReportName(name) {
    return Object.hasOwn(REPORT_COLUMNS, name);
}

export function reportExportColumns(name, { includeEmail = false } = {}) {
    const columns = REPORT_COLUMNS[name];
    if (name === 'learner-status' && includeEmail) {
        return [...columns.slice(0, 3), 'learnerEmail', ...columns.slice(3)];
    }
    return columns;
}

function parseSort(value) {
    const match = text(value).match(/^([a-zA-Z][a-zA-Z0-9]*):(asc|desc)$/);
    return !text(value) ? null : (match ? { field: match[1], direction: match[2] } : undefined);
}
const REPORT_SORTS = {
    'learner-status': ['enrolledAt', 'completedAt', 'progressPercent'],
    'examination-score': ['startedAt', 'submittedAt', 'score'],
    'attempt-history': ['startedAt', 'submittedAt', 'score'],
    certificates: ['issuedAt', 'status'],
    lrs: ['receivedAt'],
};

// Allowed ?status= per report (QA round 3 N9); lrs takes a verb id/IRI.
const REPORT_STATUSES = {
    'learner-status': ['not_started', 'learning', 'completed', 'suspended', 'rejected'],
    'examination-score': ['passed', 'failed'],
    'attempt-history': ['passed', 'failed'],
    certificates: ['issued', 'revoked', 'expired'],
};
const MAX_PAGE_SIZE = 100;

export function reportQuery(request, name = null) {
    const params = new URL(request.url).searchParams;
    const page = parsePositiveInt(params.get('page'), { fallback: 1, max: 100000, field: 'page' });
    const requestedPageSize = parsePositiveInt(params.get('pageSize'), { fallback: 20, field: 'pageSize' });
    // Above the maximum is an error, not a silent cap (N9).
    const pageSize = requestedPageSize.error || requestedPageSize.value > MAX_PAGE_SIZE ? { error: true } : { value: requestedPageSize.value };
    const integer = (name) => {
        const parsed = parsePositiveInt(params.get(name), { field: name });
        return parsed.error ? null : parsed.value;
    };
    const filters = Object.fromEntries(['courseId', 'roundId', 'groupId', 'sectionId', 'quizId', 'pathId', 'actorId', 'userId'].map((name) => [name, integer(name)]));
    const date = (name, end = false) => { const raw = params.get(name); if (!raw) return undefined; if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return null; const parsed = new Date(`${raw}T${end ? '23:59:59.999' : '00:00:00.000'}+07:00`); return Number.isNaN(parsed.getTime()) ? null : parsed; };
    filters.dateFrom = date('dateFrom'); filters.dateTo = date('dateTo', true); filters.sort = parseSort(params.get('sort'));
    filters.status = text(params.get('status')).toLowerCase(); filters.q = text(params.get('q')).toLowerCase().slice(0, 120); filters.includeEmail = params.get('includeEmail') === '1';
    const invalidId = ['courseId', 'roundId', 'groupId', 'sectionId', 'quizId', 'pathId', 'actorId', 'userId'].some((name) => filters[name] === null);
    const invalidSort = name && filters.sort && (!REPORT_SORTS[name] || !REPORT_SORTS[name].includes(filters.sort.field));
    const invalidStatus = Boolean(filters.status) && (name === 'lrs'
        ? !/^[A-Za-z0-9:/._#-]{1,200}$/.test(filters.status)
        : !(REPORT_STATUSES[name] || []).includes(filters.status));
    if (page.error || pageSize.error || invalidId || filters.dateFrom === null || filters.dateTo === null || filters.sort === undefined || invalidSort || invalidStatus || (filters.dateFrom && filters.dateTo && filters.dateFrom > filters.dateTo)) return { error: codedError(400, 'INVALID_REPORT_QUERY', 'ตัวกรองรายงานไม่ถูกต้อง') };
    return { page: page.value, pageSize: pageSize.value, filters };
}
async function scope(session, filters) {
    const organizationId = await ensureDefaultOrganization();
    const courseIds = session.isAdmin ? null : (await prisma.courseInstructor.findMany({ where: { organization_id: organizationId, userId: session.uid }, select: { courseId: true } })).map((row) => row.courseId);
    let groupUserIds = null;
    if (filters.groupId) {
        const group = await prisma.departmentGroupMetadata.findFirst({ where: { organizationId, legacyGroupId: filters.groupId }, select: { department: { select: { department_users: { select: { user_id: true } } } } } });
        groupUserIds = group ? group.department.department_users.map((row) => row.user_id) : [];
    }
    return { organizationId, courseIds, groupUserIds };
}
function courses(ctx, filters) {
    const where = { organization_id: ctx.organizationId };
    if (ctx.courseIds !== null) {
        where.id = { in: filters.courseId
            ? ctx.courseIds.filter((id) => Number(id) === filters.courseId)
            : ctx.courseIds };
    } else if (filters.courseId) {
        where.id = filters.courseId;
    }
    return where;
}
function dates(filters, field) { return filters.dateFrom || filters.dateTo ? { [field]: { ...(filters.dateFrom ? { gte: filters.dateFrom } : {}), ...(filters.dateTo ? { lte: filters.dateTo } : {}) } } : {}; }
function status(row, progress) { const value = String(row.status || '').toLowerCase(); if (value === 'rejected') return 'REJECTED'; if (['dropped', 'cancelled', 'suspended'].includes(value)) return 'SUSPENDED'; if (value === 'completed' || row.completedAt || progress >= 100) return 'COMPLETED'; return value === 'in_progress' || row.startedAt || progress > 0 ? 'LEARNING' : 'NOT_STARTED'; }
function order(sort, allowed, fallback) { return sort && allowed.includes(sort.field) ? { [sort.field]: sort.direction } : fallback; }
const REPORT_BATCH_SIZE = 500;

function matches(row, q) {
    return !q || Object.values(row).some((value) => text(value).toLowerCase().includes(q));
}

async function reportRows(model, { where, orderBy, select, map, matchesRow }, query, exportAll) {
    const { page, pageSize } = query;
    const offset = (page - 1) * pageSize;
    const args = { where, orderBy: [orderBy, { id: 'asc' }], select };
    if (!exportAll && !matchesRow) {
        const [total, rows] = await Promise.all([
            model.count({ where }),
            model.findMany({ ...args, skip: offset, take: pageSize }),
        ]);
        return { items: rows.map(map), total, page, pageSize };
    }

    // Search and learner status depend on the displayed, computed fields.
    // Scan in stable batches, retaining only this page or the export limit plus one.
    const items = [];
    let total = 0;
    let cursor;
    while (true) {
        const rows = await model.findMany({
            ...args,
            take: REPORT_BATCH_SIZE,
            ...(cursor !== undefined ? { cursor: { id: cursor }, skip: 1 } : {}),
        });
        for (const row of rows) {
            const item = map(row);
            if (matchesRow && !matchesRow(item)) continue;
            if (exportAll || (total >= offset && items.length < pageSize)) items.push(item);
            total += 1;
            if (exportAll && total > MAX_EXPORT) return { items, total, page, pageSize };
        }
        if (rows.length < REPORT_BATCH_SIZE) return { items, total, page, pageSize };
        cursor = rows.at(-1).id;
    }
}

export async function getReport(name, session, query, { exportAll = false } = {}) {
    if (!isReportName(name)) throw Object.assign(new Error('not found'), { code: 'REPORT_NOT_FOUND' });
    try {
        return await queryReport(name, session, query, exportAll);
    } catch (error) {
        console.error('[reports] query failed', { name: error?.name, code: error?.code });
        throw Object.assign(new Error('Report query failed'), { code: 'REPORT_FAILED' });
    }
}

async function queryReport(name, session, query, exportAll) {
    const { filters } = query;
    const ctx = await scope(session, filters);
    const matchesSearch = filters.q ? (item) => matches(item, filters.q) : undefined;
    if (name === 'learner-status') {
        const where = { organization_id: ctx.organizationId, courses: courses(ctx, filters), ...(filters.roundId ? { cohort_id: filters.roundId } : {}), ...(ctx.groupUserIds ? { userId: { in: ctx.groupUserIds } } : {}), ...(filters.sectionId ? { learning_progress: { some: { sectionId: filters.sectionId } } } : {}), ...dates(filters, 'enrolledAt') };
        const select = {
            id: true, userId: true, courseId: true, status: true, progressPercent: true,
            startedAt: true, completedAt: true, enrolledAt: true,
            courses: { select: { title: true, _count: { select: { sections: { where: { isActive: true } } } } } },
            organization_users: { select: { users: { select: {
                username: true,
                ...(session.isAdmin && filters.includeEmail ? { email: true } : {}),
                profile: { select: { firstName: true, lastName: true } },
            } } } },
            learning_progress: { select: { completion: true, progressPercent: true } },
        };
        const map = (row) => {
            const learner = row.organization_users.users;
            let completedSections = 0;
            let progressPercent = num(row.progressPercent);
            for (const item of row.learning_progress) {
                if (item.completion) completedSections += 1;
                progressPercent = Math.max(progressPercent, num(item.progressPercent));
            }
            const sectionCount = row.courses._count.sections;
            if (sectionCount) progressPercent = Math.max(progressPercent, completedSections / sectionCount * 100);
            const learnerName = text((learner.profile?.firstName || '') + ' ' + (learner.profile?.lastName || '')) || learner.username;
            return {
                enrollmentId: num(row.id), learnerId: num(row.userId), learnerName,
                ...(session.isAdmin && filters.includeEmail ? { learnerEmail: learner.email } : {}),
                courseId: num(row.courseId), courseTitle: row.courses.title, status: status(row, progressPercent),
                progressPercent: Math.round(progressPercent * 100) / 100,
                completedAt: row.completedAt, enrolledAt: row.enrolledAt, completedSections,
            };
        };
        const result = await reportRows(prisma.enrollment, {
            where, select, map,
            orderBy: order(filters.sort, REPORT_SORTS[name], { enrolledAt: 'desc' }),
            matchesRow: filters.status
                ? (item) => item.status.toLowerCase() === filters.status && matches(item, filters.q)
                : matchesSearch,
        }, query, exportAll);
        return { ...result, facets: { statuses: ['NOT_STARTED', 'LEARNING', 'COMPLETED', 'SUSPENDED', 'REJECTED'] } };
    }
    if (name === 'examination-score' || name === 'attempt-history') {
        const where = { enrollments: { organization_id: ctx.organizationId, courses: courses(ctx, filters), ...(ctx.groupUserIds ? { userId: { in: ctx.groupUserIds } } : {}), ...(filters.userId ? { userId: filters.userId } : {}) }, ...(filters.quizId ? { quizId: filters.quizId } : {}), ...(filters.status ? { passed: filters.status === 'passed' } : {}), ...dates(filters, 'submittedAt') };
        const select = { id: true, attemptNo: true, score: true, passed: true, startedAt: true, submittedAt: true, timedOut: true, questions: { select: { id: true, bankQuestionId: true } }, quizzes: { select: { id: true, title: true, courseId: true } }, enrollments: { select: { userId: true } } };
        const map = (row) => ({ attemptId: num(row.id), quizId: num(row.quizzes.id), quizTitle: row.quizzes.title, courseId: num(row.quizzes.courseId), learnerId: num(row.enrollments.userId), attemptNo: row.attemptNo, score: row.score === null ? null : num(row.score), passed: row.passed, startedAt: row.startedAt, submittedAt: row.submittedAt, timedOut: row.timedOut, questionCount: row.questions.length, bankQuestionCount: row.questions.filter((item) => item.bankQuestionId).length });
        return reportRows(prisma.quizAttempt, {
            where, select, map, matchesRow: matchesSearch,
            orderBy: order(filters.sort, REPORT_SORTS[name], { startedAt: 'desc' }),
        }, query, exportAll);
    }
    if (name === 'certificates') {
        const where = { ...(filters.status ? { status: filters.status } : {}), ...(filters.pathId ? { learningPathId: filters.pathId } : {}), ...dates(filters, 'issuedAt'), OR: [{ enrollment: { is: { organization_id: ctx.organizationId, courses: courses(ctx, filters), ...(ctx.groupUserIds ? { userId: { in: ctx.groupUserIds } } : {}) } } }, ...(ctx.courseIds ? [] : [{ learningPath: { is: { organization_id: ctx.organizationId } } }])] };
        const select = { id: true, status: true, issuedAt: true, verifyCode: true, recipientName: true, learningPathId: true, enrollment: { select: { courseId: true, courses: { select: { title: true } } } }, learningPath: { select: { title: true } } };
        const map = (row) => ({ id: num(row.id), status: row.status, issuedAt: row.issuedAt, verifyCode: row.verifyCode, recipientName: row.recipientName, courseId: row.enrollment ? num(row.enrollment.courseId) : null, courseTitle: row.enrollment?.courses.title || null, pathId: row.learningPathId ? num(row.learningPathId) : null, pathTitle: row.learningPath?.title || null });
        return reportRows(prisma.certificate, {
            where, select, map, matchesRow: matchesSearch,
            orderBy: order(filters.sort, REPORT_SORTS[name], { issuedAt: 'desc' }),
        }, query, exportAll);
    }
    const where = { enrollment: { organization_id: ctx.organizationId, courses: courses(ctx, filters), ...(ctx.groupUserIds ? { userId: { in: ctx.groupUserIds } } : {}) }, ...(filters.actorId ? { actorId: filters.actorId } : {}), ...(filters.status ? { verbId: filters.status } : {}), ...dates(filters, 'receivedAt') };
    const select = { id: true, statementId: true, verbId: true, objectId: true, receivedAt: true, actorId: true, enrollment: { select: { courseId: true } } };
    const map = (row) => ({ id: num(row.id), statementId: row.statementId, verb: row.verbId, object: row.objectId, actorId: row.actorId ? num(row.actorId) : null, courseId: num(row.enrollment.courseId), receivedAt: row.receivedAt });
    return reportRows(prisma.xapiStatement, {
        where, select, map, matchesRow: matchesSearch,
        orderBy: order(filters.sort, REPORT_SORTS[name], { receivedAt: 'desc' }),
    }, query, exportAll);
}
export function exportAllowed(uid) { const now = Date.now(); const hits = (exportHits.get(uid) || []).filter((at) => now - at < 60000); if (hits.length >= 6) return false; hits.push(now); exportHits.set(uid, hits); return true; }
export function csv(rows, keys = Object.keys(rows[0] || {})) {
    const cell = (value) => {
        const rawValue = value instanceof Date ? value.toISOString() : String(value ?? '');
        let valueText = text(rawValue);
        if (/^[=+\-@\t\r\n]/.test(valueText)) valueText = `'${valueText}`;
        return `"${valueText.replace(/"/g, '""')}"`;
    };
    const lines = [keys.map(cell).join(','), ...rows.map((row) => keys.map((key) => cell(row[key])).join(','))];
    return `\uFEFF${lines.join('\r\n')}\r\n`;
}
export { MAX_EXPORT };
