/** @jest-environment node */

import AdmZip from "adm-zip";
import {
  MAX_MANIFEST_BYTES,
  MAX_UNCOMPRESSED_BYTES,
  MAX_UPLOAD_BYTES,
  MAX_ZIP_ENTRIES,
  validateTinCanZip,
} from "./validate-zip";
import { extractZipSafely } from "./extract";
import fs from "fs";
import os from "os";
import path from "path";

function createZip(files = {}) {
  const zip = new AdmZip();
  for (const [name, content] of Object.entries(files)) {
    zip.addFile(name, Buffer.from(content));
  }
  return zip.toBuffer();
}

function validPackage() {
  return createZip({
    "tincan.xml":
      '<tincan><activities><activity id="lesson"><launch>index.html</launch></activity></activities></tincan>',
    "index.html": "<h1>Lesson</h1>",
  });
}

function withEntryName(buffer, from, to) {
  const copy = Buffer.from(buffer);
  let offset = 0;
  while ((offset = copy.indexOf(Buffer.from(from), offset)) >= 0) {
    copy.write(to, offset, "utf8");
    offset += from.length;
  }
  return copy;
}

function withDeclaredSize(buffer, filename, size) {
  const copy = Buffer.from(buffer);
  const name = Buffer.from(filename);
  const centralNameOffset = copy.lastIndexOf(name);
  const centralHeaderOffset = centralNameOffset - 46;
  const localNameOffset = copy.indexOf(name);
  const localHeaderOffset = localNameOffset - 30;
  copy.writeUInt32LE(size, centralHeaderOffset + 24);
  copy.writeUInt32LE(size, localHeaderOffset + 22);
  return copy;
}

describe("validateTinCanZip", () => {
  test("exports the parked-feature upload limits", () => {
    expect(MAX_UPLOAD_BYTES).toBe(200 * 1024 * 1024);
    expect(MAX_ZIP_ENTRIES).toBe(20000);
    expect(MAX_UNCOMPRESSED_BYTES).toBe(1024 * 1024 * 1024);
    expect(MAX_MANIFEST_BYTES).toBe(10 * 1024 * 1024);
  });

  test("accepts a valid TinCan package", () => {
    expect(validateTinCanZip(validPackage()).ok).toBe(true);
  });

  test.each([
    ["NOT_ZIP", Buffer.from("not a zip"), undefined],
    ["TOO_LARGE", validPackage(), { maxUploadBytes: 1 }],
    ["TOO_MANY_FILES", validPackage(), { maxZipEntries: 1 }],
    ["UNCOMPRESSED_TOO_LARGE", validPackage(), { maxUncompressedBytes: 1 }],
    ["MANIFEST_TOO_LARGE", validPackage(), { maxManifestBytes: 1 }],
  ])("returns %s", (code, buffer, options) => {
    expect(validateTinCanZip(buffer, options).error.code).toBe(code);
  });

  test("rejects a package without tincan.xml", () => {
    expect(
      validateTinCanZip(createZip({ "index.html": "lesson" })).error.code,
    ).toBe("NO_MANIFEST");
  });

  test("rejects a manifest without an activity", () => {
    expect(
      validateTinCanZip(createZip({ "tincan.xml": "<tincan />" })).error.code,
    ).toBe("NO_ACTIVITY");
  });

  test("rejects traversal paths", () => {
    const unsafe = withEntryName(validPackage(), "index.html", "../a.html");
    expect(validateTinCanZip(unsafe).error.code).toBe("UNSAFE_PATH");
  });

  test("rejects symbolic links", () => {
    const zip = new AdmZip();
    zip.addFile("tincan.xml", Buffer.from("<tincan><activity /></tincan>"));
    zip.addFile("link.html", Buffer.from("link"));
    const link = zip.getEntry("link.html");
    link.header.attr = (0o120777 << 16) >>> 0;
    expect(validateTinCanZip(zip.toBuffer()).error.code).toBe("UNSAFE_PATH");
  });

  test("rejects compressed data whose declared uncompressed size is zero", () => {
    const bomb = withDeclaredSize(validPackage(), "index.html", 0);
    expect(validateTinCanZip(bomb).error.code).toBe("UNSAFE_ENTRY");
  });

  test.each([
    "/index.htm",
    "\\index.htm",
    "C:index.ht",
    "a/C:indexx",
    "..\\xx.html",
    "bad\u0001xx.htm",
    "folder./xx",
    "folder /xx",
    "con.txtxxx",
    "lpt9.htmll",
  ])("rejects unsafe path %p", (unsafePath) => {
    const unsafe = withEntryName(validPackage(), "index.html", unsafePath);
    expect(validateTinCanZip(unsafe).error.code).toBe("UNSAFE_PATH");
  });

  test("extracts only inside the destination and rejects declared-size mismatches", () => {
    const target = fs.mkdtempSync(path.join(os.tmpdir(), "tincan-extract-"));
    try {
      const traversalZip = {
        getEntries: () => [
          {
            entryName: "../outside.html",
            isDirectory: false,
            header: { size: 1, compressedSize: 1, method: 0 },
            getCompressedData: () => Buffer.from("x"),
          },
        ],
      };
      expect(() => extractZipSafely(traversalZip, target)).toThrow(
        "Invalid ZIP entry path",
      );

      const mismatchedZip = {
        getEntries: () => [
          {
            entryName: "index.html",
            isDirectory: false,
            header: { size: 2, compressedSize: 1, method: 0 },
            getCompressedData: () => Buffer.from("x"),
          },
        ],
      };
      expect(() => extractZipSafely(mismatchedZip, target)).toThrow(
        "size does not match",
      );
    } finally {
      fs.rmSync(target, { recursive: true, force: true });
    }
  });
});
