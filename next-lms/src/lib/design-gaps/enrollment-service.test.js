import { enrollInRound } from "./enrollment-service";
import { issueCompletedPathCertificates } from "./path-certificates";

test("the round transaction rejects the second serialized request for the final seat", async () => {
  let reserved = 0;
  const prisma = {
    $transaction: async (work) =>
      work({
        cohorts: {
          findFirst: jest.fn().mockResolvedValue({
            id: 1,
            max_learners: 1,
            courses: { requiresApproval: false },
          }),
        },
        enrollment: {
          findUnique: jest.fn().mockResolvedValue(null),
          count: jest.fn().mockImplementation(() => reserved),
          upsert: jest.fn().mockImplementation(() => {
            reserved += 1;
            return { id: reserved };
          }),
        },
      }),
  };
  const first = await enrollInRound({
    prisma,
    organizationId: 1,
    userId: 1,
    courseId: 1,
    cohortId: 1,
  });
  const second = await enrollInRound({
    prisma,
    organizationId: 1,
    userId: 2,
    courseId: 1,
    cohortId: 1,
  });
  expect(first.enrollment).toBeDefined();
  expect(second.error).toBe("ROUND_FULL");
});

test("parallel requests for the final seat resolve to one success and one full", async () => {
  let reserved = 0;
  let transactionChain = Promise.resolve();
  const tx = {
    cohorts: {
      findFirst: jest.fn().mockResolvedValue({
        id: 1,
        status: "open",
        max_learners: 1,
        courses: { requiresApproval: false },
      }),
    },
    enrollment: {
      findUnique: jest.fn().mockResolvedValue(null),
      count: jest.fn().mockImplementation(async () => reserved),
      upsert: jest.fn().mockImplementation(async () => {
        reserved += 1;
        return { id: reserved, status: "enrolled" };
      }),
    },
  };
  const prisma = {
    $transaction: jest.fn((work) => {
      const run = transactionChain.then(() => work(tx));
      transactionChain = run.then(() => undefined);
      return run;
    }),
  };

  const results = await Promise.all([
    enrollInRound({ prisma, organizationId: 1, userId: 1, courseId: 1, cohortId: 1 }),
    enrollInRound({ prisma, organizationId: 1, userId: 2, courseId: 1, cohortId: 1 }),
  ]);
  expect(results.filter((result) => result.enrollment)).toHaveLength(1);
  expect(results.filter((result) => result.error === "ROUND_FULL")).toHaveLength(1);
});

test("a learner with no certificate path avoids the enrollment scan", async () => {
  const prisma = {
    user_learning_paths: { findMany: jest.fn().mockResolvedValue([]) },
    enrollment: { findMany: jest.fn() },
    $queryRaw: jest.fn(),
  };
  await expect(issueCompletedPathCertificates({ prisma, userId: 1, organizationId: 1, recipientName: "Learner" })).resolves.toEqual([]);
  expect(prisma.enrollment.findMany).not.toHaveBeenCalled();
  expect(prisma.$queryRaw).not.toHaveBeenCalled();
});

test("path certificate issuance is idempotent", async () => {
  const prisma = {
    $queryRaw: jest.fn(),
    user_learning_paths: {
      findMany: jest.fn().mockResolvedValue([
        {
          learning_paths: {
            id: 2,
            learning_path_courses: [{ course_id: 1, is_required: true }],
          },
        },
      ]),
      update: jest.fn(),
    },
    enrollment: {
      findMany: jest
        .fn()
        .mockResolvedValue([{ id: 3, courseId: 1, status: "completed" }]),
    },
    certificate: {
      findFirst: jest.fn().mockResolvedValue({ id: 9 }),
      create: jest.fn(),
    },
  };
  await expect(
    issueCompletedPathCertificates({
      prisma,
      userId: 1,
      organizationId: 1,
      recipientName: "Learner",
    }),
  ).resolves.toEqual([]);
  expect(prisma.certificate.create).not.toHaveBeenCalled();
  expect(prisma.$queryRaw.mock.calls[0][0].join('?')).toContain('FOR UPDATE');
  expect(prisma.$queryRaw.mock.invocationCallOrder[0]).toBeLessThan(prisma.enrollment.findMany.mock.invocationCallOrder[0]);
});

test("a path certificate is issued to its holder without taking a course enrolment slot", async () => {
  const prisma = {
    $queryRaw: jest.fn(),
    user_learning_paths: {
      findMany: jest.fn().mockResolvedValue([
        { learning_paths: { id: 2, learning_path_courses: [{ course_id: 1, is_required: true }] } },
      ]),
      update: jest.fn(),
    },
    enrollment: {
      findMany: jest.fn().mockResolvedValue([{ id: 3, courseId: 1, status: "completed" }]),
    },
    certificate: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 10 }),
    },
  };
  await issueCompletedPathCertificates({ prisma, userId: 1, organizationId: 1, recipientName: "Learner" });
  expect(prisma.certificate.findFirst).toHaveBeenCalledWith(expect.objectContaining({
    where: { learningPathId: 2, OR: [{ userId: 1 }, { enrollment: { userId: 1 } }] },
  }));
  const { data } = prisma.certificate.create.mock.calls[0][0];
  expect(data).toEqual(expect.objectContaining({ userId: 1, learningPathId: 2, recipientName: "Learner", status: "issued" }));
  expect(data.enrollmentId).toBeUndefined();
});

describe("QA round 2 F8 / F23", () => {
  const txWith = (existing, count = 0) => ({
    cohorts: { findFirst: jest.fn().mockResolvedValue({ id: 1, status: "open", max_learners: 1, courses: { requiresApproval: false } }) },
    enrollment: { findUnique: jest.fn().mockResolvedValue(existing), count: jest.fn().mockResolvedValue(count), upsert: jest.fn().mockResolvedValue({ id: 5 }) },
  });
  const args = (prisma) => ({ prisma, organizationId: 1, userId: 2, courseId: 1, cohortId: 1 });
  const conflict = () => Object.assign(new Error("write conflict"), { code: "P2034" });

  test("a last-seat serialization conflict is retried and the loser gets ROUND_FULL", async () => {
    const tx = txWith(null, 1);
    const $transaction = jest.fn().mockRejectedValueOnce(conflict()).mockImplementation((work) => work(tx));
    await expect(enrollInRound(args({ $transaction }))).resolves.toEqual({ error: "ROUND_FULL" });
    expect($transaction).toHaveBeenCalledTimes(2);
  });

  test("a parallel duplicate retried after a conflict is idempotent (existing seat kept)", async () => {
    const tx = txWith({ id: 5, status: "enrolled", cohort_id: 1 }, 1);
    const $transaction = jest.fn().mockRejectedValueOnce(conflict()).mockImplementation((work) => work(tx));
    const result = await enrollInRound(args({ $transaction }));
    expect(result.error).toBeUndefined();
    expect(result.enrollment).toEqual({ id: 5 });
  });

  test("bounded retries end in a coded ENROLLMENT_BUSY, never a raw P2034", async () => {
    const $transaction = jest.fn().mockImplementation(() => Promise.reject(conflict()));
    await expect(enrollInRound(args({ $transaction }))).resolves.toEqual({ error: "ENROLLMENT_BUSY" });
    expect($transaction).toHaveBeenCalledTimes(4);
  });

  test("a rejected enrolment cannot re-enrol itself: ENROLLMENT_REJECTED", async () => {
    const tx = txWith({ id: 5, status: "rejected", cohort_id: 1 });
    await expect(enrollInRound(args({ $transaction: (work) => work(tx) }))).resolves.toEqual({ error: "ENROLLMENT_REJECTED" });
    expect(tx.enrollment.upsert).not.toHaveBeenCalled();
  });
});
