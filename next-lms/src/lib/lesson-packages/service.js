import prisma from '@/lib/prisma';
import { bookError } from '@/lib/books/errors';
import { sanitizeMarkdown } from '@/lib/books/service';
import { findSectionEnrollment, recomputeLegacyCourse } from '@/lib/learning/section-progress';

// ---------------------------------------------------------------- completion rules (QA round 3 N1/N7)
// Completion is derived on the server only; the client's `completed` flag is ignored.
//  - A content page is read after CONTENT_DWELL_SEC of credited time on it.
//    Time is credited per progress beacon: at most the wall-clock seconds since
//    the previous accepted beacon (no tolerance), to the page the learner was on.
//  - Each quiz question's FIRST answer is recorded; later answers still get
//    practice feedback but never change the score.
//  - score = % of the package's questions whose first answer was correct.
//  - The package completes when every content page is read, every question is
//    answered, and score >= PASS_PERCENT. A package without questions needs
//    only the reading.
export const CONTENT_DWELL_SEC = 10;
export const PASS_PERCENT = 60;
const MAX_BEACON_CREDIT_SEC = 600;

const ACCESS_MESSAGES = {
    NOT_ENROLLED: 'ต้องลงทะเบียนหลักสูตรนี้ก่อน',
    NOT_ACTIVE: 'การลงทะเบียนนี้ไม่สามารถเรียนได้',
    PENDING_APPROVAL: 'การลงทะเบียนยังรอการอนุมัติ',
    LEARN_WINDOW_NOT_STARTED: 'ยังไม่ถึงช่วงเวลาเรียนของรอบนี้',
    LEARN_WINDOW_EXPIRED: 'หมดช่วงเวลาเรียนของรอบนี้แล้ว',
};

/** The learner's active enrolment in a course, by the player's rule (QA round 3 N5). */
export async function requireLearningAccess(userId, courseId, db = prisma) {
    const access = await findSectionEnrollment({ userId, courseId, db });
    if (!access.allowed) throw bookError(access.reason in ACCESS_MESSAGES ? access.reason : 'LESSON_PACKAGE_FORBIDDEN', ACCESS_MESSAGES[access.reason] || 'ต้องลงทะเบียนหลักสูตรนี้ก่อน', 403);
    return access.enrollment;
}

export function packagePublic(row) {
    return {
        id: Number(row.id), courseId: Number(row.courseId), title: row.title, status: row.status, version: row.version,
        pages: (row.pages || []).map((page) => ({
            id: Number(page.id), orderNo: page.orderNo, type: page.type, markdown: page.markdown || '', imageRefs: page.imageRefs || [],
            questions: (page.questions || []).map((q) => ({ id: Number(q.id), orderNo: q.orderNo, type: q.type, question: q.question, options: q.options, feedback: q.feedback || null })),
        })),
    };
}

export async function ownedPackage(id, session, db = prisma) {
    if (!Number.isSafeInteger(id) || id <= 0) throw bookError('LESSON_PACKAGE_NOT_FOUND', 'ไม่พบบทเรียน', 404);
    const item = await db.lessonPackage.findFirst({ where: { id, deletedAt: null }, select: { id: true, courseId: true, createdById: true, status: true, version: true, title: true } });
    if (!item) throw bookError('LESSON_PACKAGE_NOT_FOUND', 'ไม่พบบทเรียน', 404);
    if (!session.isAdmin && Number(item.createdById) !== Number(session.uid)) throw bookError('LESSON_PACKAGE_FORBIDDEN', 'คุณจัดการได้เฉพาะบทเรียนของตนเอง', 403);
    return item;
}

// ---------------------------------------------------------------- draft vs published (Phase 6 gap 5)
// Learners read an immutable copy taken at publish time (lesson_packages.
// published_snapshot); authors edit the live tables, which are the draft.
// Edits reach learners only when the package is published again. Page and
// question ids are kept stable across edits and copied into the snapshot, so a
// learner's per-page reading time and first answers (keyed by those ids) carry
// over to the next published version. A package published before snapshots
// existed is read from the live tables until its first edit, which freezes the
// pre-edit content first (beginDraftEdit).

/** Pages + questions (with the answer key) in the snapshot shape. */
export function snapshotOf(title, pages) {
    return {
        v: 1,
        title,
        pages: (pages || []).map((page) => ({
            id: Number(page.id), orderNo: page.orderNo, type: page.type, markdown: page.markdown || '',
            imageRefs: Array.isArray(page.imageRefs) ? page.imageRefs : [],
            questions: (page.questions || []).map((q) => ({
                id: Number(q.id), orderNo: q.orderNo, type: q.type, question: q.question,
                options: q.options, correctAnswers: q.correctAnswers, feedback: q.feedback ?? null,
            })),
        })),
    };
}

export async function draftPages(packageId, db = prisma) {
    return db.lessonPage.findMany({ where: { packageId }, orderBy: { orderNo: 'asc' }, include: { questions: { orderBy: { orderNo: 'asc' } } } });
}

/** What learners see: the snapshot, or (legacy, never edited since) the live rows. */
export async function publishedContent(item, db = prisma) {
    const snapshot = item.publishedSnapshot;
    if (snapshot && typeof snapshot === 'object' && Array.isArray(snapshot.pages)) return { title: snapshot.title || item.title, pages: snapshot.pages };
    return snapshotOf(item.title, await draftPages(item.id, db));
}

/**
 * Call inside the edit's transaction BEFORE changing pages/questions/title.
 * A published package keeps its learner copy (taken now if it has none yet)
 * and is flagged as edited after publish; every edit bumps updatedAt.
 */
export async function beginDraftEdit(tx, pkg) {
    const data = { updatedAt: new Date() };
    if (pkg.status === 'published') {
        const row = await tx.lessonPackage.findUnique({ where: { id: pkg.id }, select: { title: true, publishedSnapshot: true } });
        if (!row?.publishedSnapshot) data.publishedSnapshot = snapshotOf(row?.title ?? pkg.title, await draftPages(pkg.id, tx));
        data.draftDirty = true;
    }
    await tx.lessonPackage.update({ where: { id: pkg.id }, data });
}

/** Courses and sections that use a package (Phase 6 gap 4). */
export async function packageUsage(packageId, db = prisma) {
    const sections = await db.section.findMany({
        where: { lessonPackageId: packageId },
        orderBy: [{ courseId: 'asc' }, { orderNo: 'asc' }],
        select: { id: true, title: true, isActive: true, courseId: true, course: { select: { title: true } } },
    });
    return sections.map((s) => ({ courseId: Number(s.courseId), courseTitle: s.course?.title || '', sectionId: Number(s.id), sectionTitle: s.title, active: Boolean(s.isActive) }));
}

export async function learnerPackage(id, session, db = prisma) {
    if (!Number.isSafeInteger(id) || id <= 0) throw bookError('LESSON_PACKAGE_NOT_FOUND', 'ไม่พบบทเรียน', 404);
    const row = await db.lessonPackage.findFirst({
        where: { id, deletedAt: null, status: 'published' },
        select: { id: true, courseId: true, title: true, status: true, version: true, publishedSnapshot: true },
    });
    if (!row) throw bookError('LESSON_PACKAGE_NOT_FOUND', 'ไม่พบบทเรียน', 404);
    const enrollment = await requireLearningAccess(session.uid, row.courseId, db);
    const content = await publishedContent(row, db);
    // `pages` carries the answer key for server-side grading only; packagePublic
    // never serialises correctAnswers.
    const item = { id: row.id, courseId: row.courseId, status: row.status, version: row.version, title: content.title, pages: content.pages };
    return { item, enrollment };
}

/** Per-page reading state for the learner (Phase 6 gap 7). */
export function learnerProgressView(pages, row) {
    const state = readState(row?.quizAnswers ?? null);
    const evaluation = evaluatePackage(pages, state);
    return {
        currentPage: Math.min(Math.max(1, Number(row?.currentPage || 1)), Math.max(1, pages.length)),
        completed: Boolean(row?.completed),
        score: evaluation.score,
        contentRead: evaluation.contentRead,
        questionsAnswered: evaluation.answered,
        questionCount: evaluation.questionCount,
        updatedAt: row?.updatedAt ?? null,
        pages: pages.map((page) => {
            const seconds = Number(state.pages[String(page.id)]) || 0;
            const questions = page.questions || [];
            return page.type === 'quiz'
                ? { pageId: Number(page.id), type: 'quiz', answered: questions.length > 0 && questions.every((q) => state.first[String(q.id)] !== undefined) }
                : { pageId: Number(page.id), type: 'content', read: seconds >= CONTENT_DWELL_SEC, readSeconds: Math.min(seconds, CONTENT_DWELL_SEC) };
        }),
    };
}

export async function readablePackageImage(id, imageRef, session, db = prisma) {
    if (!Number.isSafeInteger(id) || id <= 0) throw bookError('LESSON_PACKAGE_NOT_FOUND', 'ไม่พบบทเรียน', 404);
    if (typeof imageRef !== 'string' || !/^[0-9a-f-]{36}\.(png|jpg|webp)$/.test(imageRef)) throw bookError('INVALID_IMAGE', 'รูปภาพไม่ถูกต้อง', 404);
    const item = await db.lessonPackage.findFirst({ where: { id, deletedAt: null }, select: { id: true, courseId: true, createdById: true, status: true, title: true, publishedSnapshot: true, pages: { select: { imageRefs: true } } } });
    if (!item) throw bookError('LESSON_PACKAGE_NOT_FOUND', 'ไม่พบบทเรียน', 404);
    const refsOf = (pages) => pages.some((page) => Array.isArray(page.imageRefs) && page.imageRefs.includes(imageRef));
    const inSnapshot = Array.isArray(item.publishedSnapshot?.pages) && refsOf(item.publishedSnapshot.pages);
    const author = session?.isAdmin || Number(item.createdById) === Number(session?.uid);
    // Authors see draft and published images; learners only what is published.
    const referenced = author ? (inSnapshot || refsOf(item.pages)) : (item.publishedSnapshot ? inSnapshot : refsOf(item.pages));
    if (!referenced) throw bookError('IMAGE_NOT_FOUND', 'ไม่พบรูปภาพ', 404);
    if (author) return item;
    if (item.status !== 'published') throw bookError('LESSON_PACKAGE_FORBIDDEN', 'คุณไม่มีสิทธิ์ดูรูปภาพนี้', 403);
    if (String(session?.role || '').toLowerCase() !== 'learner') throw bookError('LESSON_PACKAGE_FORBIDDEN', 'คุณไม่มีสิทธิ์ดูรูปภาพนี้', 403);
    await requireLearningAccess(session.uid, item.courseId, db);
    return item;
}

export function gradeQuizQuestions(questions, answers) {
    const normalise = (items) => [...new Set(items)].sort();
    return questions.map((question) => {
        const answer = answers[String(question.id)];
        if (!Array.isArray(answer) || answer.length > 50 || answer.some((value) => typeof value !== 'string' || value.length > 500)) throw bookError('INVALID_ANSWER', 'คำตอบไม่ถูกต้อง');
        return { question, answer, correct: JSON.stringify(normalise(answer)) === JSON.stringify(normalise(question.correctAnswers)) };
    });
}

/** Server state kept in lesson_progress.quiz_answers (older rows held a flat { questionId: answer }). */
export function readState(raw) {
    if (raw && typeof raw === 'object' && raw.v === 2) {
        return { v: 2, answers: raw.answers || {}, first: raw.first || {}, pages: raw.pages || {}, lastAt: raw.lastAt || null };
    }
    return { v: 2, answers: raw && typeof raw === 'object' ? { ...raw } : {}, first: {}, pages: {}, lastAt: null };
}

/** Pure: credit the time since the previous beacon to the page the learner was on. */
export function creditBeacon({ state, pages, previousPageNo, watchedDelta = null, now = new Date() }) {
    const next = { ...state, pages: { ...state.pages } };
    let credit = 0;
    if (state.lastAt) {
        const elapsed = Math.max(0, (now.getTime() - new Date(state.lastAt).getTime()) / 1000);
        const claimed = typeof watchedDelta === 'number' && Number.isFinite(watchedDelta) ? Math.max(0, watchedDelta) : elapsed;
        credit = Math.min(elapsed, claimed, MAX_BEACON_CREDIT_SEC);
    }
    const page = pages.find((item) => item.orderNo === previousPageNo);
    if (page && credit > 0) next.pages[String(page.id)] = Math.round(((Number(next.pages[String(page.id)]) || 0) + credit) * 100) / 100;
    next.lastAt = now.toISOString();
    return { state: next, credit };
}

/** Pure: completion and score from the server state. */
export function evaluatePackage(pages, state) {
    const contentPages = pages.filter((page) => page.type === 'content');
    const questions = pages.filter((page) => page.type === 'quiz').flatMap((page) => page.questions || []);
    const contentRead = contentPages.every((page) => (Number(state.pages[String(page.id)]) || 0) >= CONTENT_DWELL_SEC);
    const answered = questions.filter((q) => state.first[String(q.id)] !== undefined).length;
    const firstCorrect = questions.filter((q) => state.first[String(q.id)] === true).length;
    const score = questions.length ? Math.round((100 * firstCorrect) / questions.length) : null;
    const quizPassed = questions.length === 0 || (answered === questions.length && score >= PASS_PERCENT);
    return { contentRead, answered, questionCount: questions.length, score, quizPassed, completed: contentRead && quizPassed };
}

/** Loads (creating if needed) and locks the learner's progress row inside a transaction. */
export async function lockedProgress(tx, userId, packageId) {
    await tx.lessonProgress.upsert({ where: { userId_packageId: { userId, packageId } }, create: { userId, packageId }, update: {} });
    const [row] = await tx.$queryRaw`SELECT current_page AS currentPage, completed, score, quiz_answers AS quizAnswers FROM lesson_progress WHERE user_id = ${userId} AND package_id = ${packageId} FOR UPDATE`;
    let raw = row?.quizAnswers ?? null;
    if (typeof raw === 'string') {
        try { raw = JSON.parse(raw); } catch { raw = null; }
    }
    return { currentPage: Number(row?.currentPage || 1), completed: Boolean(row?.completed), state: readState(raw) };
}

/**
 * A server-derived completion of the package's section: the section's
 * learning_progress row becomes completed and the course is recomputed the
 * same way as media and legacy sections (never forced to 100 %).
 */
export async function completePackageSection({ userId, packageId, enrollment }) {
    const pkg = await prisma.lessonPackage.findUnique({ where: { id: packageId }, select: { courseId: true } });
    const section = await prisma.section.findFirst({ where: { courseId: pkg.courseId, lessonPackageId: packageId, isActive: true }, select: { id: true } });
    if (!section) return null;
    await prisma.learningProgress.upsert({
        where: { enrollmentId_sectionId: { enrollmentId: enrollment.id, sectionId: section.id } },
        create: { enrollmentId: enrollment.id, courseId: pkg.courseId, sectionId: section.id, status: 'completed', progressPercent: 100, success: true, completion: true },
        update: { status: 'completed', progressPercent: 100, success: true, completion: true },
    });
    const course = await recomputeLegacyCourse({ enrollment, courseId: pkg.courseId, userId });
    return { sectionId: Number(section.id), course };
}

export function validatePackage(body, partial = false) {
    const out = {};
    if (body.title !== undefined) {
        if (typeof body.title !== 'string' || !body.title.trim() || body.title.trim().length > 255) throw bookError('INVALID_TITLE', 'ชื่อบทเรียนไม่ถูกต้อง');
        out.title = body.title.trim();
    }
    if (body.courseId !== undefined) {
        if (typeof body.courseId !== 'number' || !Number.isSafeInteger(body.courseId) || body.courseId <= 0) throw bookError('INVALID_COURSE', 'courseId ต้องเป็นตัวเลข');
        out.courseId = body.courseId;
    }
    if (!partial && (!out.title || !out.courseId)) throw bookError('INVALID_PACKAGE', 'ต้องระบุชื่อและหลักสูตร');
    return out;
}

export function validatePage(body) {
    const type = body.type;
    if (!['content', 'quiz'].includes(type)) throw bookError('INVALID_PAGE_TYPE', 'ประเภทหน้าไม่ถูกต้อง');
    const markdown = sanitizeMarkdown(body.markdown);
    if (type === 'content' && !markdown) throw bookError('EMPTY_PAGE', 'หน้าเนื้อหาต้องมีข้อความ');
    const imageRefs = body.imageRefs === undefined ? [] : body.imageRefs;
    if (!Array.isArray(imageRefs) || imageRefs.some((x) => typeof x !== 'string' || x.length > 500)) throw bookError('INVALID_IMAGES', 'รายการรูปภาพไม่ถูกต้อง');
    return { type, markdown: markdown || null, imageRefs, questions: type === 'quiz' ? validateQuestions(body.questions) : [] };
}

export function validateQuestions(value) {
    if (!Array.isArray(value) || !value.length) throw bookError('QUIZ_REQUIRED', 'หน้าคำถามต้องมีคำถาม');
    return value.map((q, index) => {
        if (!q || !['single', 'multi', 'truefalse'].includes(q.type) || typeof q.question !== 'string' || !q.question.trim() || !Array.isArray(q.options) || !q.options.length || !Array.isArray(q.correctAnswers) || !q.correctAnswers.length) throw bookError('INVALID_QUIZ', `คำถามข้อที่ ${index + 1} ไม่ถูกต้อง`);
        if (q.options.some((x) => typeof x !== 'string' || !x.trim()) || q.correctAnswers.some((x) => typeof x !== 'string' || !q.options.includes(x))) throw bookError('INVALID_QUIZ', `ตัวเลือกคำถามข้อที่ ${index + 1} ไม่ถูกต้อง`);
        if ((q.type === 'single' || q.type === 'truefalse') && q.correctAnswers.length !== 1) throw bookError('INVALID_QUIZ', 'คำถามเลือกตอบต้องมีคำตอบถูกเพียงข้อเดียว');
        // An existing question keeps its id on edit (Phase 6 gap 5).
        if (q.id !== undefined && (typeof q.id !== 'number' || !Number.isSafeInteger(q.id) || q.id <= 0)) throw bookError('INVALID_QUIZ', `รหัสคำถามข้อที่ ${index + 1} ไม่ถูกต้อง`);
        return { id: q.id, type: q.type, question: q.question.trim(), options: q.options, correctAnswers: q.correctAnswers, feedback: typeof q.feedback === 'string' ? q.feedback.slice(0, 2000) : null };
    });
}

export async function publishChecklist(packageId, db = prisma) {
    const pages = await db.lessonPage.findMany({ where: { packageId }, include: { questions: true }, orderBy: { orderNo: 'asc' } });
    const checks = [{ key: 'has_pages', valid: pages.length > 0, message: 'มีอย่างน้อยหนึ่งหน้า' }];
    for (const page of pages) {
        if (page.type === 'content') checks.push({ key: `page_${page.id}_content`, valid: Boolean(page.markdown?.trim()), message: 'หน้าเนื้อหาต้องไม่ว่าง' });
        else checks.push({ key: `page_${page.id}_quiz`, valid: page.questions.length > 0 && page.questions.every((q) => Array.isArray(q.correctAnswers) && q.correctAnswers.length > 0), message: 'คำถามทุกข้อมีคำตอบถูก' });
    }
    return { valid: checks.every((x) => x.valid), checks };
}
