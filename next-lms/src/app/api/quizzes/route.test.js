/** @jest-environment node */
jest.mock("@/lib/prisma", () => ({
  __esModule: true,
  default: {
    quiz: { findUnique: jest.fn() },
    enrollment: { findFirst: jest.fn() },
    quizAttempt: { findFirst: jest.fn(async () => null) },
  },
}));
jest.mock("@/lib/server/auth", () => ({ requireSession: jest.fn() }));
jest.mock("@/lib/server/request-validation", () => ({
  readJsonBody: jest.fn(),
}));
jest.mock("@/lib/server/enterprise-context", () => ({
  ensureDefaultOrganization: jest.fn(),
}));
jest.mock("@/lib/server/notifications", () => ({
  createAdminNotification: jest.fn(),
  createNotification: jest.fn(),
}));
jest.mock("@/lib/server/compat-db", () => ({
  getSectionCompatMaps: jest.fn(),
}));
jest.mock("@/lib/server/section-runtime", () => ({
  resolveEffectiveCertificateConfig: jest.fn(),
}));

import prisma from "@/lib/prisma";
import { requireSession } from "@/lib/server/auth";
import { readJsonBody } from "@/lib/server/request-validation";
import { GET, POST } from "./route";

const quiz = {
  id: 5,
  title: "Q",
  passingScore: 70,
  timeLimitMin: 0,
  status: "published",
  courseId: 9,
  course: { organization_id: 1 },
  sectionId: 1,
  questions: [
    {
      id: 1,
      questionText: "a?",
      choicesJson: ["x", "y"],
      correct_answer_ids: ["1"],
    },
  ],
  quiz_attempts: [
    {
      id: 1,
      enrollmentId: 100,
      attemptNo: 1,
      score: 50,
      passed: false,
      submittedAt: null,
      answersJson: { 0: 1 },
    },
    {
      id: 2,
      enrollmentId: 200,
      attemptNo: 1,
      score: 100,
      passed: true,
      submittedAt: null,
      answersJson: { 0: 0 },
    },
  ],
};
const req = { url: "http://x/api/quizzes?id=5" };

beforeEach(() => {
  jest.clearAllMocks();
  prisma.quiz.findUnique.mockResolvedValue(quiz);
});

test("learner not enrolled gets 403", async () => {
  requireSession.mockResolvedValue({
    session: { uid: 1, role: "learner" },
    response: null,
  });
  prisma.enrollment.findFirst.mockResolvedValue(null);
  const response = await GET(req);
  expect(response.status).toBe(403);
  expect((await response.json()).error.code).toBe('ENROLLMENT_REQUIRED');
});

test("enrolled learner gets no answers and only own attempts", async () => {
  requireSession.mockResolvedValue({
    session: { uid: 1, role: "learner" },
    response: null,
  });
  prisma.enrollment.findFirst.mockResolvedValue({ id: 100, status: "in_progress" });
  const body = await (await GET(req)).json();
  expect(JSON.stringify(body)).not.toMatch(/correctAnswer|answersJson/);
  expect(body.attempts.map((a) => a.id)).toEqual([1]);
});

test.each(["draft", "archived"])("a learner gets a coded 404 for a %s quiz", async (status) => {
  requireSession.mockResolvedValue({
    session: { uid: 1, role: "learner" },
    response: null,
  });
  prisma.enrollment.findFirst.mockResolvedValue({ id: 100, status: "in_progress" });
  prisma.quiz.findUnique.mockImplementationOnce(async ({ where }) =>
    where.status === "published" ? null : { ...quiz, status },
  );
  const response = await GET(req);
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({
    error: { code: "QUIZ_NOT_FOUND", message: "ไม่พบแบบทดสอบ" },
  });
});

test.each(["published", "draft", "archived"])("admin keeps full data for a %s quiz", async (status) => {
  requireSession.mockResolvedValue({
    session: { uid: 2, role: "admin", isAdmin: true },
    response: null,
  });
  prisma.quiz.findUnique.mockResolvedValueOnce({ ...quiz, status });
  const body = await (await GET(req)).json();
  expect(prisma.quiz.findUnique).toHaveBeenLastCalledWith(expect.objectContaining({ where: { id: 5 } }));
  expect(body.questions[0].correctAnswer).toBe(1);
  expect(body.attempts).toHaveLength(2);
});

test.each([
  [{ status: 'suspended' }, 'NOT_ACTIVE'],
  [{ status: 'in_progress', learningEndAt: new Date(0) }, 'LEARN_WINDOW_EXPIRED'],
  [{ status: 'in_progress', learningStartAt: new Date('2099-01-01') }, 'LEARN_WINDOW_NOT_STARTED'],
  [{ status: 'enrolled', courseId: 9, courses: { compatAutoApprove: false } }, 'PENDING_APPROVAL'],
])('learner quiz details follow the learning window and enrollment state %j', async (state, code) => {
  requireSession.mockResolvedValue({ session: { uid: 1, role: 'learner' }, response: null });
  prisma.enrollment.findFirst.mockResolvedValue({ id: 100, ...state });
  const response = await GET(req);
  expect(response.status).toBe(403);
  expect((await response.json()).error.code).toBe(code);
  expect(prisma.enrollment.findFirst.mock.calls[0][0].where).toEqual({ userId: 1, courseId: 9, organization_id: 1 });
  expect(prisma.quizAttempt.findFirst).not.toHaveBeenCalled();
});

test.each(['bad', '1oops', '1e1', '', 0, -1, 1.5, 2 ** 53, [5], null, false])('legacy submission rejects invalid quiz ID %j without querying Prisma', async (quizId) => {
  requireSession.mockResolvedValue({ session: { uid: 1, role: 'learner' }, response: null });
  readJsonBody.mockResolvedValue({ data: { quizId, answers: [] } });
  const response = await POST(new Request('http://localhost/api/quizzes', { method: 'POST' }));
  expect(response.status).toBe(404);
  expect((await response.json()).error).toEqual({ code: 'QUIZ_NOT_FOUND', message: 'ไม่พบแบบทดสอบ' });
  expect(prisma.quiz.findUnique).not.toHaveBeenCalled();
});

test('legacy submission accepts IDs across the positive safe-integer range', async () => {
  const quizId = String(Number.MAX_SAFE_INTEGER);
  requireSession.mockResolvedValue({ session: { uid: 1, role: 'learner' }, response: null });
  readJsonBody.mockResolvedValue({ data: { quizId, answers: [] } });
  prisma.quiz.findUnique.mockResolvedValueOnce(null);
  const response = await POST(new Request('http://localhost/api/quizzes', { method: 'POST' }));
  expect(response.status).toBe(404);
  expect(prisma.quiz.findUnique).toHaveBeenCalledWith(expect.objectContaining({
    where: { id: Number.MAX_SAFE_INTEGER, status: 'published' },
  }));
});

test.each(['abc', '12abc', '', '-1', '9007199254740992'])('malformed learner quiz ID %j is a coded 404 before any lookup', async (id) => {
  requireSession.mockResolvedValue({ session: { uid: 1, role: 'learner' }, response: null });
  const response = await GET({ url: 'http://x/api/quizzes?id=' + id });
  expect(response.status).toBe(404);
  expect(await response.json()).toEqual({ error: { code: 'QUIZ_NOT_FOUND', message: 'ไม่พบแบบทดสอบ' } });
  expect(prisma.quiz.findUnique).not.toHaveBeenCalled();
});

test('an unassigned instructor gets learner questions and only their own attempts', async () => {
  requireSession.mockResolvedValue({ session: { uid: 1, role: 'instructor', organizationId: 8 }, response: null });
  prisma.enrollment.findFirst.mockResolvedValue({ id: 100, status: 'in_progress' });
  const choicesJson = [{ id: 'x', label: 'X', isCorrect: true }, { id: 'y', text: 'Y' }];
  prisma.quiz.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce({
    ...quiz, questions: [{ ...quiz.questions[0], choicesJson }],
  });
  const response = await GET(req);
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.questions[0]).not.toHaveProperty('correctAnswer');
  expect(body.questions[0].options).toEqual([{ id: 'x', text: 'X' }, { id: 'y', text: 'Y' }]);
  expect(body.attempts.map((attempt) => attempt.id)).toEqual([1]);
  expect(body.attempts[0]).not.toHaveProperty('answersJson');
  expect(prisma.quiz.findUnique).toHaveBeenLastCalledWith({
    where: { id: 5, status: 'published' },
    select: expect.objectContaining({
      quiz_attempts: expect.objectContaining({ where: { enrollments: { userId: 1 } } }),
    }),
  });
});

test('an unassigned instructor cannot read a draft quiz', async () => {
  requireSession.mockResolvedValue({ session: { uid: 1, role: 'instructor', organizationId: 8 }, response: null });
  prisma.quiz.findUnique.mockResolvedValueOnce(null).mockResolvedValueOnce(null);
  const response = await GET(req);
  expect(response.status).toBe(404);
  expect((await response.json()).error.code).toBe('QUIZ_NOT_FOUND');
});

test.each(['assigned', 'owner'])('an %s instructor keeps the staff view for quizzes in their organization', async (access) => {
  requireSession.mockResolvedValue({ session: { uid: 1, role: 'instructor', organizationId: 8 }, response: null });
  prisma.quiz.findUnique.mockImplementationOnce(async ({ where }) => {
    const course = { organization_id: 8, createdById: access === 'owner' ? 1 : 2, instructors: access === 'assigned' ? [1] : [] };
    const scope = where.course;
    const permitted = scope.organization_id === course.organization_id && scope.OR.some((rule) => {
      const assignment = rule.course_instructors?.some;
      return rule.createdById === course.createdById
        || (assignment?.organization_id === course.organization_id && course.instructors.includes(assignment.userId));
    });
    return permitted ? { ...quiz, status: 'draft' } : null;
  });
  const response = await GET(req);
  expect(response.status).toBe(200);
  const body = await response.json();
  expect(body.questions[0].correctAnswer).toBe(1);
  expect(body.attempts.map((attempt) => attempt.answersJson)).toEqual([{ 0: 1 }, { 0: 0 }]);
  expect(prisma.enrollment.findFirst).not.toHaveBeenCalled();
});
