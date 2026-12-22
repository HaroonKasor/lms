/** @jest-environment node */
const mockCanPlayMedia = jest.fn();
const mockFindUnique = jest.fn();
jest.mock("@/lib/server/auth", () => ({
  getRequestSession: jest
    .fn()
    .mockResolvedValue({ uid: 8, role: "learner" }),
}));
jest.mock("@/lib/media/access", () => ({
  canPlayMedia: (...args) => mockCanPlayMedia(...args),
}));
jest.mock("@/lib/prisma", () => ({
  __esModule: true,
  default: { mediaItem: { findUnique: (...args) => mockFindUnique(...args) } },
}));
import { GET } from "./route";

test("a learner who is not enrolled receives 403 for stream", async () => {
  mockFindUnique.mockResolvedValue({
    id: 3,
    type: "MP4",
    filePath: "private.mp4",
  });
  mockCanPlayMedia.mockResolvedValue(false);
  const response = await GET(
    new Request("http://localhost/api/media/stream/3"),
    { params: Promise.resolve({ id: "3" }) },
  );
  expect(response.status).toBe(403);
  await expect(response.json()).resolves.toEqual({
    error: {
      code: "FORBIDDEN",
      message: "Enrollment is required to stream this media",
    },
  });
});
