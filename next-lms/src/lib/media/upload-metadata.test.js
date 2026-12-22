import { detectMp4Duration, decodeUploadTitle } from './upload-metadata';

function box(type, payload, extended = false) {
    const header = Buffer.alloc(extended ? 16 : 8);
    if (extended) { header.writeUInt32BE(1, 0); header.write(type, 4, 'latin1'); header.writeBigUInt64BE(BigInt(payload.length + 16), 8); }
    else { header.writeUInt32BE(payload.length + 8, 0); header.write(type, 4, 'latin1'); }
    return Buffer.concat([header, payload]);
}

function mvhd(version, timescale, duration) {
    const payload = Buffer.alloc(version === 1 ? 32 : 20);
    payload[0] = version;
    if (version === 1) { payload.writeUInt32BE(timescale, 20); payload.writeBigUInt64BE(BigInt(duration), 24); }
    else { payload.writeUInt32BE(timescale, 12); payload.writeUInt32BE(duration, 16); }
    return box('mvhd', payload);
}

test('detects mvhd v0 and 64-bit v1 durations from a generated tiny MP4 fixture', () => {
    const ftyp = box('ftyp', Buffer.from('isom0000', 'latin1'));
    expect(detectMp4Duration(Buffer.concat([ftyp, box('moov', mvhd(0, 1000, 2500))]))).toBe(2.5);
    expect(detectMp4Duration(Buffer.concat([ftyp, box('moov', mvhd(1, 48000, 96000), true)]))).toBe(2);
});

test('fails closed for malformed boxes and decodes RFC 8187 / percent titles', () => {
    expect(detectMp4Duration(Buffer.from('00000010moov', 'latin1'))).toBeNull();
    expect(decodeUploadTitle(new Headers({ 'x-media-title*': "UTF-8'th'%E0%B8%97%E0%B8%94%E0%B8%AA%E0%B8%AD%E0%B8%9A" }))).toBe('ทดสอบ');
    expect(decodeUploadTitle(new Headers({ 'x-media-title': '%E0%B8%97%E0%B8%94%E0%B8%AA%E0%B8%AD%E0%B8%9A' }))).toBe('ทดสอบ');
    expect(decodeUploadTitle(new Headers({ 'x-media-title*': "UTF-8''%ZZ" }))).toBeNull();
});

test('keeps literal percent signs in plain titles and strips decoded control/bidi characters', () => {
    const headers = (values) => ({ get: (name) => values[name] ?? null });
    expect(decodeUploadTitle(headers({ 'x-media-title': 'วิดีโอ 100% สด' }))).toBe('วิดีโอ 100% สด');
    expect(decodeUploadTitle(headers({ 'x-media-title*': "UTF-8''safe%0A%202026%20%E2%80%AEtitle" }))).toBe('safe 2026 title');
    expect(decodeUploadTitle(headers({ 'x-media-title': 'safe\u0000\u0007title' }))).toBe('safetitle');
});
