jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {} }));

import {
  parseYouTubeId,
  isMp4MagicBytes,
  validateSegments,
} from "./validators";
import {
  clampProgressPosition,
  isCourseCompleted,
  isItemCompleted,
} from "./progress";
import { parseRangeHeader } from "./range";
import { processTranscriptQueue } from "./transcript-queue";
import { createMediaItem, deleteMediaItem, mediaCourseProgressPercent, syncBoundCourseProgress, updateProgress } from "./service";
import { completeBoundCourse } from './completion';

describe("media validators", () => {
  test("parses raw and common YouTube URL ids", () => {
    expect(parseYouTubeId("dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(
      parseYouTubeId("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=2"),
    ).toBe("dQw4w9WgXcQ");
    expect(parseYouTubeId("https://youtu.be/dQw4w9WgXcQ")).toBe("dQw4w9WgXcQ");
    expect(parseYouTubeId("not-a-video-too-long")).toBeNull();
  });
  test("recognizes ISO-BMFF MP4 ftyp brands", () => {
    expect(
      isMp4MagicBytes(
        new Uint8Array([0, 0, 0, 24, 102, 116, 121, 112, 105, 115, 111, 109]),
      ),
    ).toBe(true);
    expect(
      isMp4MagicBytes(
        new Uint8Array([110, 111, 116, 32, 97, 110, 32, 109, 112, 52]),
      ),
    ).toBe(false);
  });
  test("rejects overlapping transcript segments", () => {
    expect(
      validateSegments([
        { start: 0, end: 2, text: "one" },
        { start: 2, end: 3, text: "two" },
      ]),
    ).toHaveLength(2);
    expect(() =>
      validateSegments([
        { start: 1, end: 3, text: "one" },
        { start: 2, end: 4, text: "two" },
      ]),
    ).toThrow("non-overlapping");
  });
});

describe("media progress", () => {
  test("clamps no-skip growth and computes completion", () => {
    expect(
      clampProgressPosition({
        seekPolicy: "NO_SKIP_UNWATCHED",
        previousMax: 10,
        position: 99,
        watchedDelta: 2,
      }),
    ).toBe(17);
    expect(
      clampProgressPosition({
        seekPolicy: "FREE",
        previousMax: 10,
        position: 99,
        watchedDelta: 2,
      }),
    ).toBe(99);
    expect(isItemCompleted({ maxPositionSec: 95, durationSec: 100 })).toBe(
      true,
    );
    expect(
      isCourseCompleted({
        items: [{ mediaItemId: 1 }, { mediaItemId: 2 }],
        progress: [{ mediaItemId: 1, completed: true }],
        completionMode: "PERCENT",
        completionPercent: 50,
      }),
    ).toBe(true);
  });
});

test("parses valid byte ranges and rejects invalid ranges", () => {
  expect(parseRangeHeader("bytes=10-19", 100)).toEqual({
    start: 10,
    end: 19,
    length: 10,
  });
  expect(parseRangeHeader("bytes=-10", 100)).toEqual({
    start: 90,
    end: 99,
    length: 10,
  });
  expect(parseRangeHeader("bytes=100-101", 100)).toBeNull();
});

test("creates the media and transcript together while selecting only display fields", async () => {
  const db = { mediaItem: { create: jest.fn().mockResolvedValue({ id: 3, type: "MP4" }) } };
  await expect(createMediaItem({ type: "MP4", filePath: "private.mp4" }, db)).resolves.toEqual({ id: 3, type: "MP4" });
  const query = db.mediaItem.create.mock.calls[0][0];
  expect(query.data.transcript.create).toEqual({ source: "AI", status: "QUEUED" });
  expect(query.select.id).toBe(true);
  expect(query.select).not.toHaveProperty("filePath");
  expect(query.select).not.toHaveProperty("createdById");
});

test("delete refuses media used by a course and returns its course list", async () => {
  const db = {
    mediaCourseItem: {
      findMany: jest
        .fn()
        .mockResolvedValue([
          { mediaCourse: { id: 4, title: "Required course" } },
        ]),
    },
  };
  await expect(deleteMediaItem(9, db)).rejects.toMatchObject({
    code: "MEDIA_IN_USE",
    status: 409,
    details: { courses: [{ id: 4, title: "Required course" }] },
  });
});

test('a partial media save projects its percentage once into learning_progress', async () => {
  const progress = { mediaItemId: 4, maxPositionSec: 30, watchedSeconds: 30, completed: false };
  const db = {
    mediaCourse: { findUnique: jest.fn().mockResolvedValue({ id: 2, seekPolicy: 'FREE', completionMode: 'ALL_ITEMS', items: [{ mediaItemId: 4, mediaItem: { durationSec: 100 } }] }) },
    mediaItem: { findUnique: jest.fn().mockResolvedValue({ id: 4, durationSec: 100 }) },
    mediaProgress: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn().mockResolvedValue(progress), findMany: jest.fn().mockResolvedValue([progress]) },
    course: { findFirst: jest.fn().mockResolvedValue({ id: 9, sections: [{ id: 11 }] }) },
    enrollment: { findFirst: jest.fn().mockResolvedValue({ id: 12, courseId: 9, status: 'enrolled', progressPercent: 0, startedAt: null }), update: jest.fn() },
    learningProgress: { upsert: jest.fn() },
  };
  const result = await updateProgress({ userId: 5, mediaCourseId: 2, mediaItemId: 4, position: 30, watchedDelta: 30, durationSec: 100 }, db);
  expect(result.courseProgressPercent).toBe(30);
  expect(db.learningProgress.upsert).toHaveBeenCalledWith(expect.objectContaining({ create: expect.objectContaining({ progressPercent: 30, completion: false }) }));
  // A retry at the same position stays 30%, rather than accumulating reports.
  expect(mediaCourseProgressPercent([{ mediaItemId: 4, mediaItem: { durationSec: 100 } }], [progress])).toBe(30);
});

test('media completion retains the normal certificate/questionnaire gate', async () => {
  const enrollment = {
    id: 12, courseId: 9, userId: 5, status: 'in_progress',
    courses: { mediaCourseId: 2, authoringType: 'MEDIA', authoringCertificate: 'issue', questionnaireId: 21, questionnaire: { enabled: true, requiredForCertificate: true } },
    cohorts: { authoringCertificate: 'issue', autoApproveCertificate: true },
    organization_users: { users: { username: 'learner', profile: {} } },
  };
  const tx = {
    $queryRaw: jest.fn().mockResolvedValue([enrollment]),
    enrollment: { findFirst: jest.fn().mockResolvedValue(enrollment), findUnique: jest.fn().mockResolvedValue(enrollment), update: jest.fn().mockResolvedValue({ status: 'completed' }) },
    notifications: { create: jest.fn() },
    section: { findMany: jest.fn().mockResolvedValue([{ id: 11, sectionType: 'lesson', lessonPackageId: null, bookId: null }]) },
    quiz: { count: jest.fn().mockResolvedValue(0) },
    learningProgress: { count: jest.fn() },
    questionnaireResponse: { findUnique: jest.fn().mockResolvedValue(null) },
    certificate: { findUnique: jest.fn(), create: jest.fn() }, certificateRequest: { findUnique: jest.fn() },
  };
  await completeBoundCourse({ userId: 5, mediaCourseId: 2 }, tx);
  expect(tx.$queryRaw.mock.calls[0][0].join('?')).toContain('FOR UPDATE');
  expect(tx.enrollment.update).toHaveBeenCalled();
  expect(tx.questionnaireResponse.findUnique).toHaveBeenCalled();
  expect(tx.certificate.create).not.toHaveBeenCalled();
});

test("queue worker uses injected adapter and persists success", async () => {
  const update = jest.fn().mockResolvedValue({});
  const db = {
    transcript: {
      findMany: jest
        .fn()
        .mockResolvedValue([
          { id: 1, source: "YOUTUBE", mediaItem: { youtubeId: "dQw4w9WgXcQ" } },
        ]),
      updateMany: jest.fn().mockResolvedValue({ count: 1 }),
      update,
    },
  };
  const result = await processTranscriptQueue({
    db,
    adapters: {
      fetchYoutubeTranscript: jest
        .fn()
        .mockResolvedValue([{ start: 0, end: 1, text: "hi" }]),
    },
  });
  expect(result).toEqual({ picked: 1, done: 1, failed: 0 });
  expect(update).toHaveBeenLastCalledWith(
    expect.objectContaining({
      data: expect.objectContaining({ status: "DONE" }),
    }),
  );
});

test.each([
  { status: 'pending' },
  { status: 'enrolled', courses: { compatAutoApprove: false } },
  { status: 'in_progress', learningEndAt: new Date(0) },
  { status: 'in_progress', learningStartAt: new Date('2099-01-01') },
])('an ineligible enrollment never receives media projection credit (%j)', async (state) => {
  const db = {
    course: { findFirst: jest.fn().mockResolvedValue({ id: 9, sections: [{ id: 11 }] }) },
    enrollment: { findFirst: jest.fn().mockResolvedValue({ id: 12, courseId: 9, ...state }), update: jest.fn() },
    learningProgress: { upsert: jest.fn() },
  };
  await expect(syncBoundCourseProgress({ db, userId: 5, mediaCourseId: 2, courseCompleted: true })).resolves.toBeNull();
  expect(db.learningProgress.upsert).not.toHaveBeenCalled();
  expect(db.enrollment.update).not.toHaveBeenCalled();
});

test('an uncredited media preview returns playback state without writing clip progress', async () => {
  const db = {
    mediaCourse: { findUnique: jest.fn().mockResolvedValue({ items: [{ mediaItemId: 4 }] }) },
    mediaItem: { findUnique: jest.fn().mockResolvedValue({ durationSec: 100 }) },
    mediaProgress: { findUnique: jest.fn().mockResolvedValue(null), upsert: jest.fn() },
  };
  const result = await updateProgress({ userId: 5, mediaCourseId: 2, mediaItemId: 4, position: 90, watchedDelta: 90, lockedEnrollment: null }, db);
  expect(result).toMatchObject({ creditedSeconds: 0, courseCompleted: false, progress: { mediaItemId: 4, watchedSeconds: 0 } });
  expect(db.mediaProgress.upsert).not.toHaveBeenCalled();
});
