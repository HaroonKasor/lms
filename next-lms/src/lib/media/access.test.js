/** @jest-environment node */
jest.mock("@/lib/prisma", () => ({
  __esModule: true,
  default: { mediaCourse: { findUnique: jest.fn() }, mediaCourseItem: { findFirst: jest.fn(), findMany: jest.fn() }, enrollment: { findFirst: jest.fn() } },
}));

import prisma from "@/lib/prisma";
import { assertMediaCourseEnrollment, canPlayMedia, evaluateMediaEnrollment, findActiveMediaEnrollment, requireMediaCourseAccess } from "./access";

beforeEach(() => {
  jest.clearAllMocks();
  prisma.mediaCourse.findUnique.mockReset();
  prisma.mediaCourseItem.findFirst.mockReset().mockResolvedValue(null);
  prisma.mediaCourseItem.findMany.mockReset().mockResolvedValue([]);
  prisma.enrollment.findFirst.mockReset().mockResolvedValue(null);
});

test("anonymous preview access requires a public parent course", async () => {
  prisma.mediaCourseItem.findMany.mockResolvedValueOnce([{
    mediaCourseId: 3,
    mediaCourse: { course: { deletedAt: null, publishStatus: "published", visibility: "private", authoringType: null, categories: { isActive: true }, cohorts: [{ status: "open" }] } },
  }]);
  await expect(canPlayMedia({ session: null, mediaItemId: 8 })).resolves.toBe(false);
  prisma.mediaCourseItem.findMany.mockResolvedValueOnce([]);
  await expect(canPlayMedia({ session: null, mediaItemId: 9 })).resolves.toBe(false);
});

// QA round 2 F7: only the course's first clip is the anonymous preview.
test("anonymous visitors may play only the first clip of a public preview course", async () => {
  const link = { mediaCourseId: 3, mediaCourse: { course: { deletedAt: null, publishStatus: "published", visibility: "public", authoringType: null, categories: { isActive: true }, cohorts: [{ status: "open" }] } } };
  prisma.mediaCourseItem.findMany.mockResolvedValueOnce([link]);
  prisma.mediaCourseItem.findFirst.mockResolvedValueOnce({ mediaItemId: 6 });
  await expect(canPlayMedia({ session: null, mediaItemId: 6 })).resolves.toBe(true);
  prisma.mediaCourseItem.findMany.mockResolvedValueOnce([link]);
  prisma.mediaCourseItem.findFirst.mockResolvedValueOnce({ mediaItemId: 6 });
  await expect(canPlayMedia({ session: null, mediaItemId: 7 })).resolves.toBe(false);
  expect(prisma.mediaCourseItem.findFirst).toHaveBeenLastCalledWith(expect.objectContaining({
    where: { mediaCourseId: 3 }, orderBy: [{ sortOrder: "asc" }, { id: "asc" }],
  }));
});

test("instructors may preview only their own unbound media while admins retain access", async () => {
  const instructor = { uid: 7, role: "instructor", isAdmin: false };
  await expect(canPlayMedia({ session: instructor, mediaItemId: 3, mediaItem: { createdById: 7 } })).resolves.toBe(true);
  await expect(canPlayMedia({ session: instructor, mediaItemId: 3, mediaItem: { createdById: 8 } })).resolves.toBe(false);
  await expect(canPlayMedia({ session: { ...instructor, isAdmin: true }, mediaItemId: 3, mediaItem: { createdById: 8 } })).resolves.toBe(true);
});

describe("media enrolment access (A2)", () => {
  const now = new Date("2026-11-14T03:00:00Z");
  const day = 86_400_000;
  const base = { courseId: 46, status: "in_progress", learningStartAt: null, learningEndAt: null, cohorts: null };

  test.each([
    [{ status: "in_progress" }, true, null],
    [{ status: "completed", learningEndAt: new Date(now.getTime() - day) }, true, null],
    [{ status: "enrolled" }, true, null],
    [{ status: "pending" }, false, "PENDING_APPROVAL"], // P7-BUG-003
    [{ status: "rejected" }, false, "NOT_ACTIVE"],
    [{ status: "suspended" }, false, "NOT_ACTIVE"],
    [{ status: "cancelled" }, false, "NOT_ACTIVE"],
    [{ status: "in_progress", learningEndAt: new Date(now.getTime() - day) }, false, "LEARN_WINDOW_EXPIRED"],
    [{ status: "in_progress", learningStartAt: new Date(now.getTime() + day) }, false, "LEARN_WINDOW_NOT_STARTED"],
    [{ status: "enrolled", cohorts: { start_at: null, end_at: new Date(now.getTime() - day) } }, false, "LEARN_WINDOW_EXPIRED"],
    [{ status: "in_progress", cohorts: { start_at: new Date(now.getTime() - day), end_at: new Date(now.getTime() + day) } }, true, null],
  ])("%o → allowed %s (%s)", (row, allowed, reason) => {
    expect(evaluateMediaEnrollment({ ...base, ...row }, { now })).toEqual({ allowed, reason });
  });

  test("a legacy 'enrolled' row still waiting for approval is PENDING", () => {
    expect(evaluateMediaEnrollment({ ...base, status: "enrolled" }, { now, autoApproveByCourseId: { 46: false } }))
      .toEqual({ allowed: false, reason: "PENDING_APPROVAL" });
  });

  test("the lookup is scoped to the course bound to this media course (and courseId when given)", async () => {
    prisma.enrollment.findFirst.mockResolvedValueOnce({ ...base, id: 9 });
    const result = await findActiveMediaEnrollment({ userId: 7, mediaCourseId: 3, courseId: 46, now });
    expect(result.allowed).toBe(true);
    expect(prisma.enrollment.findFirst.mock.calls[0][0].where).toEqual({
      userId: 7, status: { in: ["enrolled", "in_progress", "completed"] }, courses: { mediaCourseId: 3, id: 46 },
    });
    prisma.enrollment.findFirst.mockResolvedValueOnce(null);
    await expect(assertMediaCourseEnrollment({ userId: 7, mediaCourseId: 3 })).resolves.toBe(false);
  });

  test("an 'enrolled' row honors the bound course's legacy approval setting", async () => {
    prisma.enrollment.findFirst.mockResolvedValueOnce({ ...base, id: 9, status: "enrolled", courses: { compatAutoApprove: false } });
    expect(await findActiveMediaEnrollment({ userId: 7, mediaCourseId: 3, now })).toEqual({ allowed: false, reason: "PENDING_APPROVAL", enrollment: null });
  });

  test("streaming without a media course checks each linked media course with the same rule", async () => {
    prisma.mediaCourseItem.findMany.mockResolvedValueOnce([{ mediaCourse: { id: 3 } }]);
    prisma.enrollment.findFirst.mockResolvedValueOnce({ ...base, id: 9, learningEndAt: new Date(Date.now() - day) });
    await expect(canPlayMedia({ session: { uid: 7, role: "learner" }, mediaItemId: 4 })).resolves.toBe(false);
  });
});
test.each([
  { learningEnd: new Date('2000-01-01') },
  { learningStart: new Date('2999-01-01') },
])("an enrolled learner cannot stream an item outside the media course window (%o)", async (window) => {
  prisma.mediaCourseItem.findMany.mockResolvedValueOnce([{ mediaCourseId: 3, mediaCourse: { id: 3, ...window } }]);
  prisma.enrollment.findFirst.mockResolvedValueOnce({ id: 9, status: "in_progress" });
  await expect(canPlayMedia({ session: { uid: 7, role: "learner" }, mediaItemId: 4 })).resolves.toBe(false);
});

test.each(["in_progress", "completed"])("an enrolled %s learner cannot use an explicit closed media course", async (status) => {
  prisma.mediaCourseItem.findMany.mockResolvedValueOnce([{ mediaCourse: { id: 3, learningEnd: new Date("2000-01-01") } }]);
  prisma.enrollment.findFirst.mockResolvedValueOnce({ id: 9, status });
  await expect(canPlayMedia({ session: { uid: 7, role: "learner" }, mediaItemId: 4, mediaCourseId: 3 })).resolves.toBe(false);
  expect(prisma.mediaCourseItem.findMany).toHaveBeenCalledWith(expect.objectContaining({ where: expect.objectContaining({ mediaItemId: 4, mediaCourseId: 3 }) }));
});

test("an enrolled learner can stream a linked item in an open media course", async () => {
  prisma.mediaCourseItem.findMany.mockResolvedValueOnce([{ mediaCourse: { id: 3 } }]);
  prisma.enrollment.findFirst.mockResolvedValueOnce({ id: 9, status: "in_progress" });
  await expect(canPlayMedia({ session: { uid: 7, role: "learner" }, mediaItemId: 4 })).resolves.toBe(true);
});

test("course enrolment cannot authorize an item outside that course", async () => {
  prisma.enrollment.findFirst.mockResolvedValueOnce({ id: 9, status: "in_progress" });
  await expect(canPlayMedia({ session: { uid: 7, role: "learner" }, mediaItemId: 4, mediaCourseId: 3 })).resolves.toBe(false);
  expect(prisma.enrollment.findFirst).not.toHaveBeenCalled();
});

describe("staff and dual-role media access", () => {
  const instructor = { uid: 7, role: "instructor" };
  const learner = { uid: 7, role: "learner" };
  const admin = { uid: 1, isAdmin: true };
  const now = new Date("2026-11-14T03:00:00Z");
  const course = { id: 3, createdById: 8, course: { id: 46, course_instructors: [] } };
  const enrollment = { id: 9, userId: 7, courseId: 46, status: "in_progress" };
  const access = (session, courseId = 46) => requireMediaCourseAccess({ session, mediaCourseId: 3, courseId, now });
  const stream = (session, extra = {}) => canPlayMedia({ session, mediaItemId: 4, mediaItem: { createdById: 8 }, now, ...extra });

  beforeEach(() => {
    prisma.mediaCourse.findUnique.mockResolvedValue(course);
  });

  test("an instructor enrolled as a learner can access another instructor's course and stream", async () => {
    prisma.enrollment.findFirst.mockResolvedValue(enrollment);
    await expect(access(instructor)).resolves.toBeUndefined();
    expect(prisma.enrollment.findFirst).toHaveBeenCalledWith(expect.objectContaining({
      where: expect.objectContaining({ userId: 7, courses: { mediaCourseId: 3, id: 46 } }),
    }));
    prisma.mediaCourseItem.findMany.mockResolvedValue([{ mediaCourse: course }]);
    await expect(stream(instructor)).resolves.toBe(true);
    expect(prisma.mediaCourseItem.findMany).toHaveBeenCalledWith(expect.objectContaining({
      where: { mediaItemId: 4, mediaCourse: { course: { enrollments: { some: { userId: 7 } } } } },
    }));
  });

  test("a bound course instructor can access media without an enrollment, including outside the window", async () => {
    prisma.mediaCourse.findUnique.mockResolvedValue({ ...course, learningEnd: new Date("2000-01-01"), course: { id: 46, course_instructors: [{ userId: 7 }] } });
    await expect(access(instructor)).resolves.toBeUndefined();
    expect(prisma.mediaCourse.findUnique).toHaveBeenCalledWith(expect.objectContaining({
      select: expect.objectContaining({ course: { select: { id: true, course_instructors: { where: { userId: 7 }, select: { userId: true }, take: 1 } } } }),
    }));
    expect(prisma.enrollment.findFirst).not.toHaveBeenCalled();
    await expect(access(instructor, 47)).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
  });

  test("unrelated instructors still cannot access another person's course or item", async () => {
    await expect(access(instructor)).rejects.toMatchObject({ status: 403, code: "FORBIDDEN" });
    await expect(stream(instructor)).resolves.toBe(false);
  });

  test.each([
    { learningStart: new Date("2999-01-01") },
    { learningEnd: new Date("2000-01-01") },
  ])("only staff with management access can bypass the media course window (%o)", async (window) => {
    prisma.mediaCourse.findUnique.mockResolvedValue({ ...course, ...window });
    await expect(access(admin)).resolves.toBeUndefined();
    prisma.mediaCourseItem.findMany.mockResolvedValue([{ mediaCourse: { ...course, ...window } }]);
    await expect(stream(admin)).resolves.toBe(true);
    await expect(stream(instructor, { mediaItem: { createdById: 7 } })).resolves.toBe(true);
    prisma.mediaCourse.findUnique.mockResolvedValue({ ...course, ...window, createdById: 7 });
    await expect(access(instructor)).resolves.toBeUndefined();
    prisma.mediaCourse.findUnique.mockResolvedValue({ ...course, ...window });
    prisma.enrollment.findFirst.mockResolvedValue(enrollment);
    for (const session of [learner, instructor]) {
      await expect(access(session)).rejects.toMatchObject({ status: 403, code: "NOT_AVAILABLE" });
      await expect(stream(session)).resolves.toBe(false);
    }
  });

  test("dual-role learners remain subject to enrollment dates", async () => {
    prisma.enrollment.findFirst.mockResolvedValue({ ...enrollment, learningEndAt: new Date("2000-01-01") });
    prisma.mediaCourseItem.findMany.mockResolvedValue([{ mediaCourse: course }]);
    await expect(access(instructor)).rejects.toMatchObject({ status: 403, code: "LEARN_WINDOW_EXPIRED" });
    await expect(stream(instructor)).resolves.toBe(false);
  });

  test.each(["owner", "assigned instructor"])("a %s can stream when the authorized link follows 20 unrelated links", async (kind) => {
    const unrelated = Array.from({ length: 20 }, (_, i) => ({ mediaCourse: { id: i + 100, createdById: 8 } }));
    const authorized = { mediaCourse: { id: 3, createdById: kind === "owner" ? 7 : 8, course: { course_instructors: kind === "assigned instructor" ? [{ userId: 7 }] : [] } } };
    const links = [...unrelated, authorized];
    prisma.mediaCourseItem.findMany.mockImplementation(async ({ take }) => links.slice(0, take));
    prisma.mediaCourseItem.findFirst.mockImplementation(async ({ where }) => {
      expect(where).toEqual({ mediaItemId: 4, mediaCourse: { OR: [
        { createdById: 7 }, { course: { course_instructors: { some: { userId: 7 } } } },
      ] } });
      return links.find(({ mediaCourse }) => mediaCourse.createdById === 7 || mediaCourse.course?.course_instructors.some(({ userId }) => userId === 7));
    });
    await expect(stream(instructor)).resolves.toBe(true);
    expect(prisma.mediaCourseItem.findFirst).toHaveBeenCalledTimes(1);
    expect(prisma.mediaCourseItem.findMany).not.toHaveBeenCalled();
  });
});

test("anonymous preview is denied outside the media course window", async () => {
  prisma.mediaCourseItem.findMany.mockResolvedValueOnce([{
    mediaCourseId: 3,
    mediaCourse: { id: 3, learningEnd: new Date("2000-01-01"), course: { deletedAt: null, publishStatus: "published", visibility: "public", authoringType: null, categories: { isActive: true }, cohorts: [{ status: "open" }] } },
  }]);
  await expect(canPlayMedia({ session: null, mediaItemId: 4 })).resolves.toBe(false);
  expect(prisma.mediaCourseItem.findFirst).not.toHaveBeenCalled();
});
