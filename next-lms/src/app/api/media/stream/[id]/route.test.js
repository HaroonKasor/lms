/** @jest-environment node */
jest.mock("@/lib/server/auth", () => ({ getRequestSession: jest.fn() }));
jest.mock("@/lib/prisma", () => ({
  __esModule: true,
  default: {
    mediaItem: { findUnique: jest.fn() },
    mediaCourseItem: { findFirst: jest.fn(), findMany: jest.fn() },
    enrollment: { findFirst: jest.fn() },
  },
}));
jest.mock("@/lib/server/compat-db", () => ({ getCourseCompatMaps: jest.fn(async () => ({ autoApproveByCourseId: {} })) }));

import fs from "fs";
import { Readable } from "stream";
import prisma from "@/lib/prisma";
import { getRequestSession } from "@/lib/server/auth";
import { GET } from "./route";

const item = { id: 3, type: "MP4", filePath: "private.mp4", createdById: 9 };
const course = { id: 4, createdById: 9 };
const learner = { uid: 8, role: "learner" };
const instructor = { ...learner, role: "instructor" };
const admin = { uid: 1, isAdmin: true };
const enrollment = { id: 5, status: "in_progress" };
const stream = () => GET(new Request("http://localhost/api/media/stream/3"), { params: Promise.resolve({ id: "3" }) });

beforeEach(() => {
  jest.clearAllMocks();
  getRequestSession.mockResolvedValue(learner);
  prisma.mediaItem.findUnique.mockResolvedValue(item);
  prisma.mediaCourseItem.findFirst.mockResolvedValue(null);
  prisma.mediaCourseItem.findMany.mockResolvedValue([]);
  prisma.enrollment.findFirst.mockResolvedValue(null);
  jest.spyOn(fs.promises, "stat").mockResolvedValue({ size: 4 });
  jest.spyOn(fs, "createReadStream").mockImplementation(() => Readable.from([Buffer.from("clip")]));
});

afterEach(() => jest.restoreAllMocks());

test.each([learner, instructor])("an unrelated caller %o receives 403 for stream", async (session) => {
  getRequestSession.mockResolvedValue(session);
  const response = await stream();
  expect(response.status).toBe(403);
  await expect(response.json()).resolves.toEqual({
    error: {
      code: "FORBIDDEN",
      message: "คุณไม่มีสิทธิ์เข้าถึงคอร์สสื่อนี้",
    },
  });
  expect(fs.promises.stat).not.toHaveBeenCalled();
  expect(fs.createReadStream).not.toHaveBeenCalled();
});

test.each([
  { learningStart: new Date("2999-01-01") },
  { learningEnd: new Date("2000-01-01") },
])("admin and item owner preview outside the media course window (%o)", async (window) => {
  prisma.mediaCourseItem.findMany.mockResolvedValue([{ mediaCourse: { ...course, ...window } }]);
  for (const session of [admin, { ...instructor, uid: item.createdById }]) {
    getRequestSession.mockResolvedValue(session);
    const response = await stream();
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("video/mp4");
    expect(await response.text()).toBe("clip");
  }
});

test.each([learner, instructor])("an enrolled caller %o still receives 403 outside the course window", async (session) => {
  getRequestSession.mockResolvedValue(session);
  prisma.mediaCourseItem.findMany.mockResolvedValue([{ mediaCourse: { ...course, learningEnd: new Date("2000-01-01") } }]);
  prisma.enrollment.findFirst.mockResolvedValue(enrollment);
  const response = await stream();
  expect(response.status).toBe(403);
  expect((await response.json()).error.code).toBe("FORBIDDEN");
  expect(fs.createReadStream).not.toHaveBeenCalled();
});

test("an enrolled instructor streams within the learning window", async () => {
  getRequestSession.mockResolvedValue(instructor);
  prisma.mediaCourseItem.findMany.mockResolvedValue([{ mediaCourse: course }]);
  prisma.enrollment.findFirst.mockResolvedValue(enrollment);
  const response = await stream();
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("clip");
});

test("the assigned instructor can stream the linked item", async () => {
  getRequestSession.mockResolvedValue(instructor);
  prisma.mediaCourseItem.findFirst.mockResolvedValue({ mediaCourseId: course.id });
  const response = await stream();
  expect(response.status).toBe(200);
  expect(await response.text()).toBe("clip");
  expect(prisma.enrollment.findFirst).not.toHaveBeenCalled();
});
