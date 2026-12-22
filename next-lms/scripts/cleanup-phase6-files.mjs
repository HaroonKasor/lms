// Disk hygiene for Phase 6 files (books + lesson packages, gap 8). Lists, and
// with --apply deletes, files in the private book store that nothing uses:
//   - lesson-package images no draft page and no published snapshot references
//     (uploaded but never saved, or replaced/removed later);
//   - book PDFs and covers that no book references (replaced uploads, removed covers);
//   - the PDF and cover of books soft-deleted more than --deleted-days ago;
//   - stale multipart staging folders (.upload-*) left by an interrupted upload.
// Only entries older than --min-age-hours (default 24) are touched, so an
// upload that is not saved yet (a package image waits for its page save) is safe.
// Dry run by default.
//   node scripts/cleanup-phase6-files.mjs [--apply] [--min-age-hours=24] [--deleted-days=30]
import dotenv from 'dotenv';
import mariadb from 'mariadb';
import { readdir, rm, stat, unlink } from 'node:fs/promises';
import path from 'node:path';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ quiet: true });

const apply = process.argv.includes('--apply');
const numberArg = (name, fallback, min) => {
    const raw = process.argv.find((arg) => arg.startsWith(`--${name}=`))?.split('=')[1];
    const value = Number(raw ?? fallback);
    return Number.isFinite(value) ? Math.max(min, value) : fallback;
};
const minAgeHours = numberArg('min-age-hours', 24, 1);
const deletedDays = numberArg('deleted-days', 30, 1);
const FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:pdf|png|jpg|webp)$/;
// Same root as getBookStorageDir() in src/lib/books/storage.js.
const root = path.resolve(process.cwd(), String(process.env.BOOK_STORAGE_DIR || process.env.MEDIA_STORAGE_DIR || 'storage/books'));

let entries = [];
try {
    entries = await readdir(root, { withFileTypes: true });
} catch {
    console.log(`No book storage at ${root}: nothing to do.`);
    process.exit(0);
}

const url = new URL(process.env.DATABASE_URL);
const pool = mariadb.createPool({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
    connectionLimit: 1,
});

const asJson = (value) => {
    if (value === null || value === undefined) return null;
    if (typeof value === 'string') { try { return JSON.parse(value); } catch { return null; } }
    return value;
};

const connection = await pool.getConnection();
try {
    const keep = new Set();
    const deletedBookFiles = new Set();
    // Books: live rows and rows deleted less than --deleted-days ago keep their files.
    const books = await connection.query(
        'SELECT pdf_path AS pdf, cover_path AS cover, (deleted_at IS NOT NULL AND deleted_at < DATE_SUB(NOW(), INTERVAL ? DAY)) AS expired FROM books',
        [deletedDays],
    );
    for (const row of books) {
        for (const name of [row.pdf, row.cover]) {
            if (!name) continue;
            if (Number(row.expired)) deletedBookFiles.add(name);
            else keep.add(name);
        }
    }
    // Package images: the draft pages and the published snapshot of every package.
    const pages = await connection.query('SELECT image_refs AS refs FROM lesson_pages');
    for (const row of pages) for (const ref of asJson(row.refs) || []) if (typeof ref === 'string') keep.add(ref);
    const snapshots = await connection.query('SELECT published_snapshot AS snapshot FROM lesson_packages WHERE published_snapshot IS NOT NULL');
    for (const row of snapshots) {
        for (const page of asJson(row.snapshot)?.pages || []) for (const ref of page.imageRefs || []) if (typeof ref === 'string') keep.add(ref);
    }

    const cutoff = Date.now() - minAgeHours * 3600 * 1000;
    const counts = { unreferenced: 0, deletedBook: 0, staging: 0, removed: 0, bytes: 0 };
    for (const entry of entries) {
        const full = path.join(root, entry.name);
        const info = await stat(full);
        if (info.mtimeMs > cutoff) continue;
        if (entry.isDirectory()) {
            if (!entry.name.startsWith('.upload-')) continue;
            counts.staging += 1;
            console.log(`${apply ? 'removed' : 'stale'} staging ${entry.name}/`);
            if (apply) { await rm(full, { recursive: true, force: true }); counts.removed += 1; }
            continue;
        }
        if (!FILE.test(entry.name) || keep.has(entry.name)) continue;
        const kind = deletedBookFiles.has(entry.name) ? 'deleted-book' : 'unreferenced';
        counts[kind === 'deleted-book' ? 'deletedBook' : 'unreferenced'] += 1;
        counts.bytes += info.size;
        console.log(`${apply ? 'removed' : 'candidate'} ${kind} ${entry.name} (${info.size} bytes)`);
        if (apply) { await unlink(full); counts.removed += 1; }
    }
    console.log(`${counts.unreferenced} unreferenced file(s), ${counts.deletedBook} file(s) of books deleted > ${deletedDays} days, ${counts.staging} stale staging folder(s); ${(counts.bytes / 1048576).toFixed(1)} MB; older than ${minAgeHours} h. ${apply ? `${counts.removed} removed.` : 'Dry run (pass --apply to delete).'}`);
} finally {
    connection.release();
    await pool.end();
}
