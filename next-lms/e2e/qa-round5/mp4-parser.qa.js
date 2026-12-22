/** @jest-environment node */
/*
 * QA round 5: MP4 duration parser fuzz (malformed, huge, truncated, zero-size, 64-bit size boxes) and the
 * bounded prefix accumulator. Technique: WSTG-INPV (malformed input / boundary values), fuzzing.
 * Run: node node_modules/jest/bin/jest.js --runInBand --testMatch "**\/e2e/qa-round5/mp4-parser.qa.js"
 */
import { detectMp4Duration, appendBoundedPrefix } from '@/lib/media/upload-metadata';

const box = (type, body, size = 8 + body.length) => { const h = Buffer.alloc(8); h.writeUInt32BE(size >>> 0, 0); h.write(type, 4, 'latin1'); return Buffer.concat([h, body]); };
const mvhd = (version, timescale, duration) => {
    const b = Buffer.alloc(version === 1 ? 32 : 20); b[0] = version;
    if (version === 1) { b.writeUInt32BE(timescale, 20); b.writeBigUInt64BE(BigInt(duration), 24); } else { b.writeUInt32BE(timescale, 12); b.writeUInt32BE(duration, 16); }
    return box('mvhd', b);
};
const ftyp = box('ftyp', Buffer.from('isom\0\0\0\0isommp41', 'latin1'));

test('parser returns sane values or null, never throws or hangs', () => {
    const cases = {
        valid: Buffer.concat([ftyp, box('moov', mvhd(0, 1000, 30000))]),
        v1: Buffer.concat([ftyp, box('moov', mvhd(1, 1000, 45000))]),
        zeroTimescale: Buffer.concat([ftyp, box('moov', mvhd(0, 0, 30000))]),
        hugeDuration: Buffer.concat([ftyp, box('moov', mvhd(1, 1, 2 ** 52))]),
        tinyDuration: Buffer.concat([ftyp, box('moov', mvhd(0, 1000, 1))]),
        truncatedMvhd: Buffer.concat([ftyp, box('moov', box('mvhd', Buffer.from([0, 0, 0])))]),
        sizeBeyondBuffer: Buffer.concat([ftyp, box('moov', Buffer.alloc(4), 1 << 30)]),
        sizeZeroToEnd: Buffer.concat([ftyp, box('moov', mvhd(0, 1000, 5000), 0)]),
        size64Huge: Buffer.concat([ftyp, (() => { const b = Buffer.alloc(16); b.writeUInt32BE(1, 0); b.write('moov', 4, 'latin1'); b.writeBigUInt64BE(2n ** 63n, 8); return b; })()]),
        sizeLessThanHeader: Buffer.concat([ftyp, box('moov', Buffer.alloc(8), 4)]),
        childOverflow: Buffer.concat([ftyp, box('moov', box('mvhd', Buffer.alloc(4), 9999))]),
        badVersion: Buffer.concat([ftyp, box('moov', (() => { const b = mvhd(0, 1000, 3000); b[8] = 7; return b; })())]),
        empty: Buffer.alloc(0),
        notBuffer: 'string',
        manyTinyBoxes: Buffer.concat(Array.from({ length: 50000 }, () => box('free', Buffer.alloc(0)))),
    };
    const out = {};
    const t0 = Date.now();
    for (const [k, v] of Object.entries(cases)) out[k] = detectMp4Duration(v);
    console.log(JSON.stringify(out), `${Date.now() - t0} ms`);
    expect(out.valid).toBe(30);
    expect(out.v1).toBe(45);
    for (const k of ['zeroTimescale', 'hugeDuration', 'truncatedMvhd', 'sizeBeyondBuffer', 'size64Huge', 'sizeLessThanHeader', 'childOverflow', 'badVersion', 'empty', 'notBuffer', 'manyTinyBoxes']) expect(out[k]).toBeNull();
    expect(Date.now() - t0).toBeLessThan(2000);
    // tinyDuration (0.001 s) is accepted: the server trusts container metadata for completion maths.
    console.log('tinyDuration accepted as', out.tinyDuration, 'sizeZeroToEnd ->', out.sizeZeroToEnd);
});

test('bounded prefix never exceeds 8 MiB', () => {
    let p = Buffer.alloc(0);
    for (let i = 0; i < 200; i += 1) p = appendBoundedPrefix(p, Buffer.alloc(64 * 1024));
    expect(p.length).toBe(8 * 1024 * 1024);
});
