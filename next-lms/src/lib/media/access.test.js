/** @jest-environment node */
jest.mock("@/lib/prisma", () => ({
  __esModule: true,
  default: { mediaCourseItem: { findFirst: jest.fn(), findMany: jest.fn() }, enrollment: { findFirst: jest.fn() } },
}));
jest.mock("@/lib/server/compat-db", () => ({ getCourseCompatMaps: jest.fn(async () => ({ autoApproveByCourseId: {} })) }));

import prisma from "@/lib/prisma";
import { getCourseCompatMaps } from "@/lib/server/compat-db";
import { assertMediaCourseEnrollment, canPlayMedia, evaluateMediaEnrollment, findActiveMediaEnrollment } from "./access";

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

  test("an 'enrolled' row consults the legacy approval map", async () => {
    prisma.enrollment.findFirst.mockResolvedValueOnce({ ...base, id: 9, status: "enrolled" });
    getCourseCompatMaps.mockResolvedValueOnce({ autoApproveByCourseId: { 46: false } });
    expect(await findActiveMediaEnrollment({ userId: 7, mediaCourseId: 3, now })).toEqual({ allowed: false, reason: "PENDING_APPROVAL", enrollment: null });
  });

  test("streaming without a media course checks each linked media course with the same rule", async () => {
    prisma.mediaCourseItem.findMany.mockResolvedValueOnce([{ mediaCourseId: 3 }]);
    prisma.enrollment.findFirst.mockResolvedValueOnce({ ...base, id: 9, learningEndAt: new Date(Date.now() - day) });
    await expect(canPlayMedia({ session: { uid: 7, role: "learner" }, mediaItemId: 4 })).resolves.toBe(false);
  });
});
