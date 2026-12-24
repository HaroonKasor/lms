/** @jest-environment node */
// Static guards for scripts/seed-demo.mjs (it connects to a database on import,
// so it is checked as text). Owner report 2026-11-14: generated "AI slop"
// gradient covers overwrote the real photos on every run.
const fs = require('node:fs');
const path = require('node:path');
const { isUploadedImageUrl } = require('../src/lib/media/validators');

const source = fs.readFileSync(path.join(__dirname, 'seed-demo.mjs'), 'utf8');

test('the seed never writes or generates image files', () => {
    expect(source).not.toMatch(/writeFile|mkdir|zlib|deflate|demoCoverPng|ensureDemoCovers|demo-covers/);
});

test('course covers point at real files under public/images/courses and fall back to null', () => {
    const files = [...source.matchAll(/:\s*'([a-z0-9-]+\.jpg)'/g)].map((match) => match[1]);
    expect(files.length).toBeGreaterThanOrEqual(8);
    expect(source).toMatch(/`\/images\/courses\/\$\{file\}`/);
    expect(source).toMatch(/return null;/);
});

test('demo media durations match the real video and the course has two clips', () => {
    expect(source).toMatch(/const YOUTUBE_DURATION_SEC = 1344;/);
    expect(source).not.toMatch(/duration_sec = 240|, 240, 240/);
    expect(source).toMatch(/title: 'ฝึกนำเสนอให้มั่นใจ'/);
});

function expectAllowedMediaImage(expression) {
    const value = expression.trim();
    if (value.toUpperCase() === 'NULL') return;
    // The seed currently uses literal SQL values. A non-literal expression
    // needs a test that proves its resolved value passes the same allowlist.
    const literal = value.match(/^'([^']*)'$/)?.[1];
    expect(literal).toBeDefined();
    expect(isUploadedImageUrl(literal)).toBe(true);
}

test.each([
    ['media_courses', 'cover_path'],
    ['media_items', 'thumbnail_path'],
])('demo seed writes only allowed image references to %s.%s', (table, column) => {
    const writes = [...source.matchAll(new RegExp('`((?:INSERT INTO|UPDATE)\\s+' + table + '\\b[^`]+)`', 'gi'))]
        .map((match) => match[1]);
    const inserts = writes.filter((sql) => /^INSERT INTO\b/i.test(sql));
    const updates = writes.filter((sql) => /^UPDATE\b/i.test(sql));
    expect(inserts.length).toBeGreaterThan(0);
    expect(updates.length).toBeGreaterThan(0);

    for (const sql of inserts) {
        const [, columns, values] = sql.match(/\(([^)]+)\)\s+VALUES\s*\(([\s\S]+)\)\s*$/i);
        const names = columns.split(',').map((name) => name.trim());
        const expressions = values.split(',');
        expect(expressions).toHaveLength(names.length);
        const index = names.indexOf(column);
        expect(index).toBeGreaterThanOrEqual(0);
        expectAllowedMediaImage(expressions[index]);
    }

    for (const sql of updates) {
        const assignment = sql.match(new RegExp('\\b' + column + '\\s*=\\s*([^,]+)', 'i'));
        expect(assignment).not.toBeNull();
        expectAllowedMediaImage(assignment[1]);
    }
});
