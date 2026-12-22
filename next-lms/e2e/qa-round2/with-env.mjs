/*
 * Run a command with .env.local loaded into its environment, without printing it.
 * Usage (from next-lms/): node e2e/qa-round2/with-env.mjs <cmd> [args...]
 *   e.g. node e2e/qa-round2/with-env.mjs node node_modules/jest/bin/jest.js --runInBand --testMatch "**\/e2e/qa-phase0/**\/*.qa.js"
 */
import { spawnSync } from 'node:child_process';
import dotenv from 'dotenv';

const env = { ...process.env };
dotenv.config({ path: '.env.local', quiet: true, processEnv: env });
const [cmd, ...args] = process.argv.slice(2);
const r = spawnSync(cmd, args, { stdio: 'inherit', env, shell: false });
process.exit(r.status ?? 1);
