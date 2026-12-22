/** @jest-environment node */
// QA round 2 F6: tables come from Prisma migrations only. Application code
// must not create, alter or drop tables at runtime.
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.join(__dirname, '..', '..');
const DDL = /\b(?:CREATE|ALTER|DROP)\s+TABLE\b/i;

function sourceFiles(dir, out = []) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === 'generated' || entry.name === 'node_modules') continue;
        const full = path.join(dir, entry.name);
        if (entry.isDirectory()) sourceFiles(full, out);
        else if (/\.(?:js|jsx|mjs|ts|tsx)$/.test(entry.name) && !/\.test\.[jt]sx?$/.test(entry.name)) out.push(full);
    }
    return out;
}

test('no runtime CREATE/ALTER/DROP TABLE anywhere under src/', () => {
    const offenders = sourceFiles(ROOT).filter((file) => DDL.test(fs.readFileSync(file, 'utf8'))).map((file) => path.relative(ROOT, file));
    expect(offenders).toEqual([]);
}, 30_000); // scans every source file: slow when the full suite runs in parallel

test('the newsletter and cookie-consent tables are created by migrations', () => {
    const migrations = path.join(ROOT, '..', 'prisma', 'migrations');
    const sql = fs.readdirSync(migrations)
        .filter((name) => fs.existsSync(path.join(migrations, name, 'migration.sql')))
        .map((name) => fs.readFileSync(path.join(migrations, name, 'migration.sql'), 'utf8'))
        .join('\n');
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS `newsletter_subscribers`/);
    expect(sql).toMatch(/CREATE TABLE IF NOT EXISTS `cookie_consent_logs`/);
});
