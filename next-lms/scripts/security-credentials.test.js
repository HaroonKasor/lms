/** @jest-environment node */
const fs = require('node:fs');
const path = require('node:path');

const source = (file) => fs.readFileSync(path.resolve(__dirname, file), 'utf8');

test('seed and smoke scripts require credentials from environment', () => {
    expect(source('seed-demo.mjs')).toMatch(/const DEV_PASSWORD = process\.env\.DEMO_PASSWORD;/);
    expect(source('seed-demo.mjs')).toMatch(/if \(!DEV_PASSWORD\) throw/);
    expect(source('smoke-api.mjs')).toMatch(/const DEMO_PASSWORD = process\.env\.DEMO_PASSWORD;/);
    expect(source('smoke-api.mjs')).toMatch(/if \(!DEMO_PASSWORD\) throw/);
});

test('shared QA HTTP helper has no literal password fallback', () => {
    const code = source('../e2e/phase7/lib/core.mjs');
    expect(code).toMatch(/export const DEMO_PW = process\.env\.DEMO_PASSWORD \|\| envValue\('DEMO_PASSWORD'\);/);
    expect(code).toMatch(/if \(!password\) throw/);
});

test.each(['backfill-course-design-gaps.mjs', 'backup-db.cjs', 'restore-db.cjs', 'seed-skills-assessment.mjs'])('%s requires explicitly supplied DB credentials', (file) => {
    const code = source(file);
    expect(code).toMatch(/if \(!process\.env\.DB_USER \|\| !process\.env\.DB_PASSWORD\) throw/);
    expect(code).not.toMatch(/process\.env\.DB_(?:USER|PASSWORD) \|\|\s*['"]/);
});
