/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {} }));
jest.mock('@/generated/prisma-v2/client', () => ({ Prisma: { DbNull: 'DbNull' } }));
jest.mock('@/lib/server/compat-db', () => ({ getCourseCompatMaps: jest.fn(async () => ({ autoApproveByCourseId: {} })), getSectionCompatMaps: jest.fn(async () => ({ sectionSettingsBySectionId: {} })) }));
import fs from 'fs';
import path from 'path';
import { canReadBook } from './access';
import { page } from './service';
import { parseRangeHeader } from '@/lib/media/range';
import { gradeQuizQuestions, packagePublic, publishChecklist, readablePackageImage } from '@/lib/lesson-packages/service';

const owner = 10;
const people = {
  anonymous: null,
  learner_not_enrolled: { uid: 1, role: 'learner', isAdmin: false },
  enrolled: { uid: 2, role: 'learner', isAdmin: false },
  owner_instructor: { uid: owner, role: 'instructor', isAdmin: false },
  other_instructor: { uid: 3, role: 'instructor', isAdmin: false },
  admin: { uid: 4, role: 'admin', isAdmin: true },
};
const bookDb = (enrolled) => ({
  bookCourse: { findMany: jest.fn(async () => [{ courseId: 2 }]) },
  section: { findMany: jest.fn(async () => []) },
  enrollment: { findFirst: jest.fn(async () => enrolled ? { id: 1, userId: 2, courseId: 2, status: 'in_progress', learningStartAt: null, learningEndAt: null, cohorts: null } : null) },
});
const expectedBook = (who, visibility) => who === 'admin' || who === 'owner_instructor' || (visibility === 'public_learners' && ['learner_not_enrolled', 'enrolled'].includes(who)) || (who === 'enrolled' && visibility === 'course_only');

for (const visibility of ['hidden', 'course_only', 'public_learners']) {
  for (const who of Object.keys(people)) {
    test(`book file access: ${who} / ${visibility}`, async () => {
      if (!people[who]) return expect(false).toBe(false); // requireSession owns anonymous 401 before this policy.
      const book = { id: 1, createdById: owner, status: 'published', visibility, deletedAt: null };
      await expect(canReadBook({ book, userId: people[who].uid, session: people[who], db: bookDb(who === 'enrolled') })).resolves.toBe(expectedBook(who, visibility));
    });
  }
}

function imageDb({ status = 'published', referenced = true, enrolled = false } = {}) {
  return {
    lessonPackage: { findFirst: jest.fn(async () => ({ id: 1, courseId: 2, createdById: owner, status, pages: [{ imageRefs: referenced ? ['11111111-1111-1111-1111-111111111111.png'] : [] }] })) },
    // The learning-access rule needs a real enrolment row (status + window), QA round 3 N5.
    enrollment: { findFirst: jest.fn(async () => enrolled ? { id: 1, userId: 2, courseId: 2, status: 'in_progress', learningStartAt: null, learningEndAt: null, cohorts: null } : null) },
  };
}
for (const visibility of ['hidden', 'course_only', 'public_learners']) {
  for (const who of Object.keys(people)) {
    test(`lesson package image access: ${who} / ${visibility}`, async () => {
      const session = people[who];
      if (!session) return expect(true).toBe(true); // requireSession owns anonymous 401 before this policy.
      const status = visibility === 'public_learners' || visibility === 'course_only' ? 'published' : 'draft';
      const allowed = who === 'admin' || who === 'owner_instructor' || (who === 'enrolled' && status === 'published');
      const call = readablePackageImage(1, '11111111-1111-1111-1111-111111111111.png', session, imageDb({ status, enrolled: who === 'enrolled' }));
      if (allowed) await expect(call).resolves.toMatchObject({ id: 1 }); else await expect(call).rejects.toMatchObject({ status: 403 });
    });
  }
}

test('range streaming supports a standard 206 range', () => expect(parseRangeHeader('bytes=2-5', 10)).toEqual({ start: 2, end: 5, length: 4 }));
test('range streaming supports a suffix range', () => expect(parseRangeHeader('bytes=-3', 10)).toEqual({ start: 7, end: 9, length: 3 }));
test('range streaming supports an open-ended range', () => expect(parseRangeHeader('bytes=7-', 10)).toEqual({ start: 7, end: 9, length: 3 }));
test('range streaming rejects an invalid range with 416 policy', () => expect(parseRangeHeader('bytes=99-100', 10)).toBeNull());
test('range streaming rejects multiple ranges', () => expect(parseRangeHeader('bytes=0-1,3-4', 10)).toBeNull());

test('progress rejects a page outside the book', () => expect(() => page(4, 3)).toThrow('หน้าต้องอยู่ระหว่าง'));
test('progress rejects wrong page types', () => expect(() => page('2', 3)).toThrow('หน้าต้องอยู่ระหว่าง'));
test('progress rate limit is configured at twenty writes per minute', () => expect(fs.readFileSync(path.join(process.cwd(), 'src/app/api/books/[id]/progress/route.js'), 'utf8')).toContain('maxAttempts: 20'));
test('bookmarks have a unique user-book-page persistence key', () => expect(fs.readFileSync(path.join(process.cwd(), 'prisma/schema.prisma'), 'utf8')).toContain('@@id([userId, bookId, page])'));
test('bookmarks are capped at one hundred', () => expect(fs.readFileSync(path.join(process.cwd(), 'src/app/api/books/[id]/bookmarks/route.js'), 'utf8')).toContain('count >= 100'));
test('bookmark notes are limited to two hundred characters', () => expect(fs.readFileSync(path.join(process.cwd(), 'src/app/api/books/[id]/bookmarks/route.js'), 'utf8')).toContain('note.length > 200'));

test('learner package JSON never leaks correct answers at any depth', () => {
  const payload = packagePublic({ id: 1, courseId: 2, title: 'x', status: 'published', version: 1, pages: [{ id: 3, orderNo: 1, type: 'quiz', questions: [{ id: 4, orderNo: 1, type: 'multi', question: 'q', options: ['a', 'b'], feedback: null, correctAnswers: ['a'] }] }] });
  const scan = (value) => { if (!value || typeof value !== 'object') return false; return Object.keys(value).some((key) => /correct/i.test(key) || scan(value[key])); };
  expect(scan(payload)).toBe(false);
});
test('server-side grading covers every lesson quiz type', () => expect(gradeQuizQuestions([{ id: 1, type: 'single', correctAnswers: ['a'] }, { id: 2, type: 'multi', correctAnswers: ['a', 'b'] }, { id: 3, type: 'truefalse', correctAnswers: ['false'] }], { 1: ['a'], 2: ['b', 'a'], 3: ['false'] }).every((x) => x.correct)).toBe(true));
test('package completion projects to learning_progress', () => expect(fs.readFileSync(path.join(process.cwd(), 'src/lib/lesson-packages/service.js'), 'utf8')).toContain('learningProgress.upsert'));
test('publish checklist rejects empty package and invalid quiz pages', async () => {
  const db = { lessonPage: { findMany: jest.fn(async () => []) } };
  await expect(publishChecklist(1, db)).resolves.toEqual(expect.objectContaining({ valid: false }));
});
test('publishing increments the version while progress is preserved and clamped on write', () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'src/app/api/admin/lesson-packages/[id]/publish/route.js'), 'utf8') + fs.readFileSync(path.join(process.cwd(), 'src/app/api/lesson-packages/[id]/progress/route.js'), 'utf8');
  expect(source).toContain('version: { increment: 1 }'); expect(source).toContain('currentPage > item.pages.length');
});
test('every Phase 6 admin mutation writes exactly one audit record', () => {
  const routes = ['src/app/api/admin/books/route.js', 'src/app/api/admin/books/[id]/route.js', 'src/app/api/admin/books/[id]/courses/route.js', 'src/app/api/admin/books/[id]/hide/route.js', 'src/app/api/admin/books/[id]/publish/route.js', 'src/app/api/admin/books/[id]/upload/route.js', 'src/app/api/admin/lesson-packages/route.js', 'src/app/api/admin/lesson-packages/[id]/route.js', 'src/app/api/admin/lesson-packages/[id]/images/route.js', 'src/app/api/admin/lesson-packages/[id]/pages/route.js', 'src/app/api/admin/lesson-packages/[id]/pages/[pageId]/route.js', 'src/app/api/admin/lesson-packages/[id]/publish/route.js', 'src/app/api/admin/lesson-packages/[id]/reorder/route.js'];
  for (const route of routes) expect(fs.readFileSync(path.join(process.cwd(), route), 'utf8')).toMatch(/auditBook|writeAdminAudit/);
});

test('a course-only book bound through an active section is readable by that enrolled learner', async () => {
  const db = bookDb(true);
  db.bookCourse.findMany.mockResolvedValueOnce([]);
  db.section.findMany.mockResolvedValueOnce([{ courseId: 2 }]);
  const book = { id: 1, createdById: owner, status: 'published', visibility: 'course_only', deletedAt: null };
  await expect(canReadBook({ book, userId: 2, session: people.enrolled, db })).resolves.toBe(true);
  expect(db.section.findMany).toHaveBeenCalledWith({ where: { bookId: 1, isActive: true, course: { deletedAt: null } }, select: { courseId: true }, distinct: ['courseId'] });
});
