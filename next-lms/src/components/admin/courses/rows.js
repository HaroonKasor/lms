// Pure helpers for the admin course list: how a course reads in the table,
// filtering / sorting / paging, and which bulk actions the API will accept.
// The server decides access; these only shape what is shown.

export const PAGE_SIZE = 10;
export const TYPES = ['MEDIA', 'EXAM', 'CLASSROOM', 'TINCAN'];
export const STATUSES = ['active', 'inactive', 'draft'];

const hasText = (value) => String(value || '').replace(/<[^>]*>/g, '').trim().length > 0;

/** draft = publishing choices never made (saved with "บันทึกร่าง"); otherwise the chosen status. */
export function courseStatus(course) {
    if (!course?.authoringApproval || !course?.authoringCertificate) return 'draft';
    return course.authoringStatus === 'active' ? 'active' : 'inactive';
}

export function courseVisibility(course) {
    if (course?.authoringVisibility) return course.authoringVisibility === 'public' ? 'public' : 'hidden';
    return course?.visibility === 'public' ? 'public' : 'hidden';
}

/** A round's stored policy wins; a missing value falls back to the course (spec: rounds). */
function effective(round, course, field) {
    return round?.[field] ?? course?.[field] ?? null;
}

/**
 * "การรับสมัคร": how many rounds take registrations right now.
 * kind: 'open' (count) · 'closed' (rounds exist, none open) · 'none' (no rounds).
 */
export function registrationSummary(course, now = new Date()) {
    const rounds = Array.isArray(course?.cohorts) ? course.cohorts : [];
    if (rounds.length === 0) return { kind: 'none', count: 0 };
    const at = now.getTime();
    const open = rounds.filter((round) => {
        if (effective(round, course, 'authoringStatus') !== 'active') return false;
        const start = round.registration_start ? new Date(round.registration_start).getTime() : null;
        const end = round.registration_end ? new Date(round.registration_end).getTime() : null;
        return (start === null || start <= at) && (end === null || end >= at);
    }).length;
    return open > 0 ? { kind: 'open', count: open } : { kind: 'closed', count: 0 };
}

/** Open rounds that are also public: what the catalogue needs before learners see the course. */
export function openPublicRounds(course, now = new Date()) {
    const rounds = Array.isArray(course?.cohorts) ? course.cohorts : [];
    const at = now.getTime();
    return rounds.filter((round) => effective(round, course, 'authoringStatus') === 'active'
        && effective(round, course, 'authoringVisibility') === 'public'
        && (!round.registration_end || new Date(round.registration_end).getTime() >= at)).length;
}

/**
 * A course the PATCH endpoint will accept a publishing change for: every
 * publishing choice made, plus the fields a non-draft save re-checks
 * (description, at least one instructor, the type's binding).
 */
export function isComplete(course) {
    if (!course?.authoringType) return false;
    if (courseStatus(course) === 'draft') return false;
    if (course.authoringCertificate === 'issue'
        && (typeof course.autoApproveCertificate !== 'boolean' || typeof course.allowCertificatePrint !== 'boolean')) return false;
    if (!hasText(course.description)) return false;
    if (!Array.isArray(course.instructorIds) || course.instructorIds.length === 0) return false;
    if (course.authoringType === 'MEDIA' && !course.mediaCourseId) return false;
    if (course.authoringType === 'EXAM' && !course.examCategoryKey) return false;
    return true;
}

export const canPublish = (course) => isComplete(course) && !(courseStatus(course) === 'active' && courseVisibility(course) === 'public');
export const canHide = (course) => isComplete(course) && courseVisibility(course) === 'public';

/** The full publishing set PATCH requires, from the stored course, with overrides. */
export function publishingPayload(course, overrides = {}) {
    return {
        status: course.authoringStatus,
        visibility: course.authoringVisibility,
        approval: course.authoringApproval,
        certificate: course.authoringType === 'EXAM' ? 'none' : course.authoringCertificate,
        autoApproveCertificate: course.autoApproveCertificate ?? undefined,
        allowPrint: course.allowCertificatePrint ?? undefined,
        certificateTemplateKey: course.certificateTemplateKey ?? undefined,
        ...overrides,
    };
}

export const DEFAULT_QUERY = { q: '', status: '', type: '', category: '', page: 1, sort: null };

/** URL → list query; unknown values fall back to "all". */
export function parseQuery(params) {
    const get = (key) => (typeof params?.get === 'function' ? params.get(key) : params?.[key]) || '';
    const status = STATUSES.includes(get('status')) ? get('status') : '';
    const type = TYPES.includes(get('type')) ? get('type') : '';
    const category = /^\d{1,12}$/.test(get('category')) ? get('category') : '';
    const page = Math.max(1, Math.min(10_000, Number.parseInt(get('page'), 10) || 1));
    const q = String(get('q')).slice(0, 100);
    const sortRaw = get('sort');
    const sortMatch = /^(code|title)-(asc|desc)$/.exec(sortRaw);
    const sort = sortMatch ? { key: sortMatch[1], direction: sortMatch[2] } : null;
    return { q, status, type, category, page, sort };
}

export function queryToSearch(query) {
    const params = new URLSearchParams();
    if (query.q) params.set('q', query.q);
    if (query.status) params.set('status', query.status);
    if (query.type) params.set('type', query.type);
    if (query.category) params.set('category', query.category);
    if (query.sort) params.set('sort', `${query.sort.key}-${query.sort.direction}`);
    if (query.page > 1) params.set('page', String(query.page));
    const text = params.toString();
    return text ? `?${text}` : '';
}

export const isFiltered = (query) => Boolean(query.q || query.status || query.type || query.category);

const collator = new Intl.Collator('th', { numeric: true, sensitivity: 'base' });

/** Filter + sort (newest first by default). Paging is separate so the count is the filtered total. */
export function filterCourses(courses, query) {
    const q = query.q.trim().toLowerCase();
    let list = (courses || []).filter((course) => {
        if (q) {
            const hay = [course.courseCode, course.title, course.titleEn].filter(Boolean).join(' ').toLowerCase();
            if (!hay.includes(q)) return false;
        }
        if (query.status && courseStatus(course) !== query.status) return false;
        if (query.type && course.authoringType !== query.type) return false;
        if (query.category && String(course.categoryId) !== String(query.category)) return false;
        return true;
    });
    if (query.sort) {
        const pick = query.sort.key === 'code' ? (x) => x.courseCode || '' : (x) => x.title || '';
        const dir = query.sort.direction === 'desc' ? -1 : 1;
        list = [...list].sort((a, b) => collator.compare(pick(a), pick(b)) * dir);
    } else {
        list = [...list].sort((a, b) => Number(b.id) - Number(a.id));
    }
    return list;
}

/**
 * The list query as server params, or null when the server cannot answer it
 * (the derived "draft" status, sorting by code or descending title): then
 * the full list is fetched and filtered here as before.
 */
export function serverParams(query, size = PAGE_SIZE) {
    if (query.status === 'draft') return null;
    if (query.sort && !(query.sort.key === 'title' && query.sort.direction === 'asc')) return null;
    return {
        q: query.q.trim(),
        status: query.status,
        type: query.type,
        category: query.category,
        sort: query.sort ? 'title' : 'newest',
        page: query.page,
        pageSize: size,
    };
}

export function pageOf(list, page, size = PAGE_SIZE) {
    const count = Math.max(1, Math.ceil(list.length / size));
    const current = Math.min(Math.max(1, page), count);
    return { page: current, rows: list.slice((current - 1) * size, current * size) };
}

/** "SAF-001, PDP-014 และอีก 3 คอร์ส" for confirm dialogs. */
export function summariseCodes(courses, more, limit = 3) {
    const codes = courses.slice(0, limit).map((course) => course.courseCode || course.title);
    const rest = courses.length - codes.length;
    return rest > 0 ? `${codes.join(', ')} ${more(rest)}` : codes.join(', ');
}
