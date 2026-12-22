// Removes uploaded course covers that no course references (4b item 3):
// uploads that were never saved, or replaced covers. Only files older than
// --min-age-hours (default 24) are touched, so an upload in progress is safe.
// Dry run by default; pass --apply to delete.
//   node scripts/cleanup-cover-orphans.mjs [--apply] [--min-age-hours=24]
import dotenv from 'dotenv';
import mariadb from 'mariadb';
import { readdir, stat, unlink } from 'node:fs/promises';
import path from 'node:path';

dotenv.config({ path: '.env.local', quiet: true });
dotenv.config({ quiet: true });

const apply = process.argv.includes('--apply');
const ageArg = process.argv.find((arg) => arg.startsWith('--min-age-hours='));
const minAgeHours = Math.max(1, Number(ageArg?.split('=')[1] || 24));
const FILE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|jpg|webp)$/;
const root = path.resolve(process.cwd(), 'storage', 'course-covers');

const url = new URL(process.env.DATABASE_URL);
const pool = mariadb.createPool({
    host: url.hostname,
    port: Number(url.port || 3306),
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    database: url.pathname.slice(1),
    connectionLimit: 1,
});

let orgDirs = [];
try {
    orgDirs = (await readdir(root, { withFileTypes: true })).filter((entry) => entry.isDirectory() && /^\d+$/.test(entry.name));
} catch {
    console.log('No storage/course-covers directory: nothing to do.');
    await pool.end();
    process.exit(0);
}

const connection = await pool.getConnection();
try {
    const rows = await connection.query("SELECT DISTINCT cover_image_path AS p FROM courses WHERE cover_image_path LIKE 'storage/course-covers/%'");
    const referenced = new Set(rows.map((row) => row.p));
    const cutoff = Date.now() - minAgeHours * 3600 * 1000;
    let orphans = 0;
    let removed = 0;
    for (const dir of orgDirs) {
        for (const name of await readdir(path.join(root, dir.name))) {
            if (!FILE.test(name)) continue;
            const relative = `storage/course-covers/${dir.name}/${name}`;
            if (referenced.has(relative)) continue;
            const full = path.join(root, dir.name, name);
            if ((await stat(full)).mtimeMs > cutoff) continue;
            orphans += 1;
            if (apply) {
                await unlink(full);
                removed += 1;
            }
            console.log(`${apply ? 'removed' : 'orphan'} ${relative}`);
        }
    }
    console.log(`${orphans} orphan cover(s) older than ${minAgeHours} h; ${apply ? `${removed} removed` : 'dry run (pass --apply to delete)'}.`);
} finally {
    connection.release();
    await pool.end();
}
