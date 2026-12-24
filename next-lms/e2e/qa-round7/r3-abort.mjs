#!/usr/bin/env node
/* QA round 7 pass 3: does an aborted book upload leave a temp dir? Checks the count mid-stream and after the abort. */
import './env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { admin, mkBook, cleanup, rec, saveResults, BASE } from './lib.mjs';

const store = path.resolve(process.env.BOOK_STORAGE_DIR || '.local-media');
const temps = () => fs.readdirSync(store).filter((f) => f.startsWith('.upload-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const a = await admin();
try {
    const book = await mkBook({ cookie: a, publish: false });
    for (const [label, total, sent] of [['small-body', 3 * 1024 * 1024, 1024 * 1024], ['body-under-proxy-limit', 40 * 1024 * 1024, 8 * 1024 * 1024]]) {
        const before = temps().length;
        let mid = null;
        const u = new URL(BASE); const boundary = `----qa${crypto.randomBytes(6).toString('hex')}`;
        const q = http.request({ host: u.hostname, port: u.port, path: `/api/admin/books/${book.id}/upload`, method: 'POST', headers: { cookie: a, 'content-type': `multipart/form-data; boundary=${boundary}`, 'content-length': total, 'x-forwarded-for': `172.31.200.${crypto.randomInt(1, 250)}` } });
        let status = 'none';
        q.on('response', (res) => { status = res.statusCode; res.resume(); });
        q.on('error', () => {});
        q.write(`--${boundary}\r\nContent-Disposition: form-data; name="pdf"; filename="b.pdf"\r\nContent-Type: application/pdf\r\n\r\n%PDF-1.4\n`);
        for (let i = 0; i < sent / 65536; i += 1) { q.write(Buffer.alloc(65536, 32)); await sleep(5); }
        await sleep(1500);
        mid = temps().length;
        q.destroy();
        await sleep(4000);
        const after = temps().length;
        rec('MP', `abort-${label}`, `upload aborted after ${sent / 1048576} MB of ${total / 1048576} MB`, { status: `${before}->${mid}->${after}` }, after <= before, `temp dirs before ${before}, mid-stream ${mid}, 4 s after abort ${after}; response before abort: ${status}`);
    }
} catch (e) { console.log(`ERROR ${e.stack || e.message}`); }
const left = await cleanup();
rec('cleanup', 'leftovers', 'fixture cleanup', { status: left.length }, left.length === 0, left.join(' ; '));
saveResults('r3-abort');
