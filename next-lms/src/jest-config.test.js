/** @jest-environment node */

import { execFileSync } from 'node:child_process';
import path from 'node:path';

test('the unit Jest config excludes every e2e test path', () => {
    // Resolve the real config in a fresh process, as the Jest CLI does.
    // Next's config loader cannot be called again inside Jest's sandbox.
    const output = execFileSync(process.execPath, [
        '-e',
        "require('./jest.config.cjs')().then(config => process.stdout.write(JSON.stringify(config.testPathIgnorePatterns)))",
    ], {
        cwd: path.resolve(__dirname, '..'),
        encoding: 'utf8',
    });
    expect(JSON.parse(output)).toContain('<rootDir>/e2e/');
}, 15000);
