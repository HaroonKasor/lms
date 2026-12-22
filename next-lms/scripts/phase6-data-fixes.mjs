// One-off Phase 6 data fixes. Dry run by default; --apply writes.
//   node scripts/phase6-data-fixes.mjs [--apply]
// 1. Lesson-package Markdown stored with HTML entities (&amp; &lt; ...) before
//    gap 6 is re-sanitised with the current rules, which store plain
//    characters (draft pages and published snapshots). Idempotent: rows already
//    in the new form are unchanged.
// 2. books.pdf_size is filled from the stored file for books uploaded before
//    the column existed (the original file name cannot be recovered: it stays
//    null and the admin UI shows the title instead).
import dotenv from 'dotenv';
import mariadb from 'mariadb';
import { stat } from 'node:fs/promises';
import path from 'node:path';
import { sanitizeMarkdown } from '../src/lib/books/markdown-text.js';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ quiet: true });

const apply = process.argv.includes('--apply');
const root = path.resolve(process.cwd(), String(process.env.BOOK_STORAGE_DIR || process.env.MEDIA_STORAGE_DIR || 'storage/books'));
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
const STORED = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.pdf$/;

const connection = await pool.getConnection();
try {
    let pages = 0;
    for (const row of await connection.query('SELECT id, markdown FROM lesson_pages WHERE markdown IS NOT NULL')) {
        const next = sanitizeMarkdown(row.markdown);
        if (next === row.markdown) continue;
        pages += 1;
        if (apply) await connection.query('UPDATE lesson_pages SET markdown = ? WHERE id = ?', [next || null, row.id]);
    }
    let snapshots = 0;
    for (const row of await connection.query('SELECT id, published_snapshot AS snapshot FROM lesson_packages WHERE published_snapshot IS NOT NULL')) {
        const snapshot = asJson(row.snapshot);
        if (!snapshot?.pages) continue;
        let changed = false;
        for (const page of snapshot.pages) {
            const next = sanitizeMarkdown(page.markdown || '');
            if (next !== (page.markdown || '')) { page.markdown = next; changed = true; }
        }
        if (!changed) continue;
        snapshots += 1;
        if (apply) await connection.query('UPDATE lesson_packages SET published_snapshot = ? WHERE id = ?', [JSON.stringify(snapshot), row.id]);
    }
    let sizes = 0;
    let missing = 0;
    for (const row of await connection.query("SELECT id, pdf_path AS pdf FROM books WHERE pdf_size IS NULL AND pdf_path <> ''")) {
        if (!STORED.test(String(row.pdf))) continue;
        try {
            const info = await stat(path.join(root, row.pdf));
            sizes += 1;
            if (apply) await connection.query('UPDATE books SET pdf_size = ? WHERE id = ?', [info.size, row.id]);
        } catch {
            missing += 1;
        }
    }
    console.log(`Markdown: ${pages} page(s), ${snapshots} snapshot(s) to rewrite. Book sizes: ${sizes} to fill, ${missing} file(s) missing. ${apply ? 'Applied.' : 'Dry run (pass --apply to write).'}`);
} finally {
    connection.release();
    await pool.end();
}
