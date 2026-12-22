/** @jest-environment node */
// Static guards for scripts/seed-demo.mjs (it connects to a database on import,
// so it is checked as text). Owner report 2026-11-14: generated "AI slop"
// gradient covers overwrote the real photos on every run.
const fs = require('node:fs');
const path = require('node:path');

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
