import {
  evaluateRoundAvailability,
  enrollmentTransition,
  initialEnrollmentStatus,
  reservesSeat,
} from "./enrollment";
import { cancelEnrollment } from "./enrollment-service";
import { attemptsLeft, canSubmitAttempt, isAttemptTimedOut } from "./quiz";
import { publicInstructor } from "./course";
import { isPathComplete } from "./path-certificates";

describe("design gap domain rules", () => {
  test("enforces round registration window and final seat", () => {
    expect(
      evaluateRoundAvailability(
        { registration_end: new Date("2020-01-01") },
        0,
      ),
    ).toMatchObject({ code: "REGISTRATION_CLOSED" });
    expect(evaluateRoundAvailability({ max_learners: 1 }, 1)).toMatchObject({
      code: "ROUND_FULL",
    });
    expect(evaluateRoundAvailability({ max_learners: 1 }, 0)).toMatchObject({
      allowed: true,
    });
  });

  test.each([null, undefined, ""])("treats %s max learners as unlimited", (max_learners) => {
    expect(evaluateRoundAvailability({ max_learners }, 100)).toMatchObject({
      allowed: true,
      code: null,
    });
  });

  test("does not treat zero as unlimited because authoring requires a positive cap", () => {
    expect(evaluateRoundAvailability({ max_learners: 0 }, 0)).toMatchObject({
      allowed: false,
      code: "ROUND_FULL",
    });
  });

  test("counts only enrolled, in-progress, and pending statuses as seats", () => {
    expect(["enrolled", "in_progress", "pending"].map((status) => reservesSeat(status))).toEqual([
      true, true, true,
    ]);
    expect(["completed", "cancelled", "rejected"].map((status) => reservesSeat(status))).toEqual([
      false, false, false,
    ]);
  });

  test("pending requests have explicit approve and reject transitions", () => {
    expect(initialEnrollmentStatus(true)).toBe("pending");
    expect(enrollmentTransition("pending", "enrolled")).toBe("enrolled");
    expect(enrollmentTransition("pending", "rejected")).toBe("rejected");
  });

  test("cancel deletes progress but does not touch certificates", async () => {
    const tx = {
      learningProgress: { deleteMany: jest.fn() },
      quizAttempt: { deleteMany: jest.fn() },
      mediaProgress: { deleteMany: jest.fn() },
      xapiRegistration: { deleteMany: jest.fn() },
      enrollment: {
        update: jest.fn().mockResolvedValue({ status: "cancelled" }),
      },
    };
    await cancelEnrollment(tx, { id: 4, userId: 2, courseId: 3 });
    expect(tx.learningProgress.deleteMany).toHaveBeenCalled();
    expect(tx.quizAttempt.deleteMany).toHaveBeenCalled();
    expect(tx.xapiRegistration.deleteMany).toHaveBeenCalled();
    expect(tx.certificate).toBeUndefined();
  });

  test("enforces quiz attempts and thirty second timeout grace", () => {
    expect(canSubmitAttempt(2, 2)).toBe(false);
    expect(attemptsLeft(2, 1)).toBe(1);
    const startedAt = new Date("2026-01-01T00:00:00Z");
    expect(
      isAttemptTimedOut(startedAt, 1, new Date("2026-01-01T00:01:30Z")),
    ).toBe(false);
    expect(
      isAttemptTimedOut(startedAt, 1, new Date("2026-01-01T00:01:31Z")),
    ).toBe(true);
  });

  test("public instructor projection never includes private fields", () => {
    const item = publicInstructor({
      id: 7,
      username: "teacher",
      email: "private@example.test",
      profile: { phone: "0123", bio: "Bio", expertise: ["JS"] },
    });
    expect(item).toEqual(
      expect.objectContaining({ name: "ผู้เรียน", bio: "Bio" }),
    );
    expect(item.email).toBeUndefined();
    expect(item.phone).toBeUndefined();
  });

  test("public display names never fall back to login usernames", async () => {
    const { publicUserName } = await import("@/lib/server/public-user");
    expect(publicUserName({ username: "private-login", profile: {} })).toBe("ผู้เรียน");
    expect(publicUserName({ username: "private-login", profile: { firstName: "", lastName: "" } })).not.toContain("private-login");
  });

  test("issues a path only when every required course completed", () => {
    const courses = [
      { course_id: 1, is_required: true },
      { course_id: 2, is_required: true },
    ];
    expect(
      isPathComplete(courses, [{ courseId: 1, status: "completed" }]),
    ).toBe(false);
    expect(
      isPathComplete(courses, [
        { courseId: 1, status: "completed" },
        { courseId: 2, status: "completed" },
      ]),
    ).toBe(true);
  });
});
