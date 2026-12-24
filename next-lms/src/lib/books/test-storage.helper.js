import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Register a fresh storage root for each test, including tests that reject uploads.
export function installBookStorageFixture() {
  let storageDir;
  let previousStorageDir;

  beforeEach(() => {
    previousStorageDir = process.env.BOOK_STORAGE_DIR;
    storageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'goskillup-book-test-'));
    process.env.BOOK_STORAGE_DIR = storageDir;
  });

  afterEach(async () => {
    if (previousStorageDir === undefined) delete process.env.BOOK_STORAGE_DIR;
    else process.env.BOOK_STORAGE_DIR = previousStorageDir;
    await fs.promises.rm(storageDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  });

  return () => storageDir;
}
