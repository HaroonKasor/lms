/** @jest-environment node */

import AdmZip from "adm-zip";
import fs from "fs";
import os from "os";
import path from "path";

jest.mock("@/lib/server/auth", () => ({
  requireSession: jest.fn(async () => ({ response: null })),
}));
jest.mock("@/lib/server/compat-db", () => ({
  deleteContent: jest.fn(),
  listContents: jest.fn(async () => []),
  saveContent: jest.fn(async (content) => content),
}));

function createPackage() {
  const zip = new AdmZip();
  zip.addFile(
    "tincan.xml",
    Buffer.from(
      '<tincan><activity id="lesson"><launch>index.html</launch></activity></tincan>',
    ),
  );
  zip.addFile("index.html", Buffer.from("<h1>Lesson</h1>"));
  return zip.toBuffer();
}

test("uploads a valid package to a configured server-only storage directory", async () => {
  const tempStorage = fs.mkdtempSync(path.join(os.tmpdir(), "tincan-storage-"));
  const oldEnabled = process.env.TINCAN_ENABLED;
  const oldOrigin = process.env.TINCAN_CONTENT_ORIGIN;
  const oldStorage = process.env.TINCAN_STORAGE_DIR;
  try {
    process.env.TINCAN_ENABLED = "true";
    process.env.TINCAN_CONTENT_ORIGIN = "https://content.example.test";
    process.env.TINCAN_STORAGE_DIR = tempStorage;
    jest.resetModules();
    const { POST } = require("./route");
    const form = new FormData();
    form.set("title", "Safe package");
    form.set(
      "file",
      new Blob([createPackage()], { type: "application/zip" }),
      "lesson.zip",
    );
    const response = await POST(
      new Request("http://localhost/api/content/upload", {
        method: "POST",
        body: form,
      }),
    );
    const body = await response.json();

    expect(response.status).toBe(200);
    expect(body.content.entryPoint).toMatch(/^content\/[^/]+\/index\.html$/);
    expect(
      fs.existsSync(path.join(tempStorage, body.content.id, "index.html")),
    ).toBe(true);
    expect(
      fs.existsSync(path.join(tempStorage, body.content.id, "package.zip")),
    ).toBe(false);
  } finally {
    if (oldEnabled === undefined) delete process.env.TINCAN_ENABLED;
    else process.env.TINCAN_ENABLED = oldEnabled;
    if (oldOrigin === undefined) delete process.env.TINCAN_CONTENT_ORIGIN;
    else process.env.TINCAN_CONTENT_ORIGIN = oldOrigin;
    if (oldStorage === undefined) delete process.env.TINCAN_STORAGE_DIR;
    else process.env.TINCAN_STORAGE_DIR = oldStorage;
    fs.rmSync(tempStorage, { recursive: true, force: true });
  }
});
