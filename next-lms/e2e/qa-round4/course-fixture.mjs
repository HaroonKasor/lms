/*
 * QA round 4 fixture: an admin-owned QA course (never the seeded 46–54) with rounds, a lesson section
 * and helpers. Only qa-r4 data is created. Import from the round-4 scripts.
 */
import { req, session, errCode, uniq } from '../qa-round2/lib.mjs';
import { withDb } from '../qa-round2/db.mjs';

const TAG = (process.env.QA_TAG || 'r4').toUpperCase();

const d = (days) => new Date(Date.now() + days * 864e5).toISOString();
export async function makeCourse(tag = 'c', extra = {}) {
    const admin = await session('demo-admin');
    const cat = (await withDb((c) => c.query("SELECT id FROM categories WHERE code='DEMO-OFFICE'")))[0].id;
    const body = {
        courseCode: `QA-${TAG}-${tag}-${uniq()}`, title: `QA-${TAG} ${tag}`, titleEn: `QA ${TAG} ${tag}`, categoryId: cat, type: 'CLASSROOM',
        description: '<p>qa</p>', instructorIds: [36], status: 'active', visibility: 'public', approval: 'auto', certificate: 'none', ...extra,
    };
    const r = await req('/api/admin/courses', { method: 'POST', cookie: admin, body });
    const id = r.data?.course?.id ?? r.data?.id;
    if (!id) throw new Error(`course create failed ${r.status} ${errCode(r)} ${r.data?.error?.field || ''} ${r.text.slice(0, 200)}`);
    return { id, admin };
}
export async function makeRound(courseId, { approval = 'auto', learnStart = -1, learnEnd = 30, maxLearners } = {}) {
    const admin = await session('demo-admin');
    const r = await req(`/api/admin/courses/${courseId}/rounds`, { method: 'POST', cookie: admin, body: { code: `QA-${TAG}-${uniq()}`, name: `QA ${TAG} round`, detail: '<p>qa</p>', registrationStart: d(-2), registrationEnd: d(5), learningStart: d(learnStart), learningEnd: d(learnEnd), status: 'active', visibility: 'public', approval, certificate: 'none', ...(maxLearners ? { maxLearners } : {}) } });
    const id = r.data?.round?.id ?? r.data?.id;
    if (!id) throw new Error(`round create failed ${r.status} ${errCode(r)} ${r.data?.error?.field || ''}`);
    return id;
}
/** Adds a lesson section to a QA course directly (no API exists) and optionally binds a package. */
export async function addSection(courseId, { lessonPackageId = null, title = `QA ${TAG} lesson` } = {}) {
    return withDb(async (c) => {
        const org = (await c.query('SELECT organization_id o FROM courses WHERE id=?', [courseId]))[0].o;
        const n = (await c.query('SELECT COALESCE(MAX(order_no),0)+1 n FROM sections WHERE course_id=?', [courseId]))[0].n;
        const r = await c.query("INSERT INTO sections (course_id, title, order_no, section_type, is_active, is_public, is_preview, lesson_package_id) VALUES (?, ?, ?, 'lesson', 1, 1, 0, ?)", [courseId, title, n, lessonPackageId]);
        void org; return Number(r.insertId);
    });
}
