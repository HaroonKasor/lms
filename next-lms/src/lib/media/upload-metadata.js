const MAX_MP4_METADATA_BYTES = 8 * 1024 * 1024;

function readUint64(buffer, offset) {
    if (offset + 8 > buffer.length) return null;
    const value = buffer.readBigUInt64BE(offset);
    return value <= BigInt(Number.MAX_SAFE_INTEGER) ? Number(value) : null;
}

function boxAt(buffer, offset, end) {
    if (offset + 8 > end) return null;
    const size32 = buffer.readUInt32BE(offset);
    const type = buffer.toString('latin1', offset + 4, offset + 8);
    let headerSize = 8;
    let size = size32;
    if (size32 === 1) {
        size = readUint64(buffer, offset + 8);
        headerSize = 16;
    } else if (size32 === 0) {
        size = end - offset;
    }
    if (!Number.isSafeInteger(size) || size < headerSize || offset + size > end) return null;
    return { type, start: offset, contentStart: offset + headerSize, end: offset + size };
}

function mvhdDuration(buffer, box) {
    const offset = box.contentStart;
    if (offset + 4 > box.end) return null;
    const version = buffer[offset];
    const timescaleOffset = version === 1 ? offset + 20 : version === 0 ? offset + 12 : -1;
    const durationOffset = version === 1 ? offset + 24 : version === 0 ? offset + 16 : -1;
    if (timescaleOffset < 0 || timescaleOffset + 4 > box.end) return null;
    const timescale = buffer.readUInt32BE(timescaleOffset);
    const duration = version === 1 ? readUint64(buffer, durationOffset) : (durationOffset + 4 <= box.end ? buffer.readUInt32BE(durationOffset) : null);
    if (!timescale || !Number.isFinite(duration) || duration < 0) return null;
    const seconds = duration / timescale;
    // Reject corrupt/unhelpful values and avoid creating a misleading zero.
    return Number.isFinite(seconds) && seconds > 0 && seconds <= 10 * 365 * 24 * 60 * 60 ? Math.round(seconds * 1000) / 1000 : null;
}

/** Reads only an already-bounded prefix. It never trusts malformed box sizes. */
export function detectMp4Duration(buffer) {
    if (!Buffer.isBuffer(buffer) || buffer.length < 16) return null;
    let offset = 0;
    while (offset < buffer.length) {
        const box = boxAt(buffer, offset, buffer.length);
        if (!box) return null;
        if (box.type === 'moov') {
            let childOffset = box.contentStart;
            while (childOffset < box.end) {
                const child = boxAt(buffer, childOffset, box.end);
                if (!child) return null;
                if (child.type === 'mvhd') return mvhdDuration(buffer, child);
                childOffset = child.end;
            }
            return null;
        }
        offset = box.end;
    }
    return null;
}

export function appendBoundedPrefix(prefix, chunk) {
    if (prefix.length >= MAX_MP4_METADATA_BYTES) return prefix;
    const remaining = MAX_MP4_METADATA_BYTES - prefix.length;
    return Buffer.concat([prefix, Buffer.from(chunk).subarray(0, remaining)]);
}

export function decodeUploadTitle(headers) {
    const extended = headers.get('x-media-title*');
    const plain = headers.get('x-media-title');
    let value = extended ?? plain ?? '';
    if (extended != null) {
        const match = /^utf-8'(?:[A-Za-z0-9-]*)'(.*)$/i.exec(String(extended));
        if (!match) return null;
        value = match[1];
    }
    const raw = String(value);
    let decoded = raw;
    try {
        decoded = decodeURIComponent(raw);
    } catch {
        // RFC 8187 values must be valid percent-encoded UTF-8. A plain header
        // may legitimately contain a literal "%" (for example, "100% สด").
        if (extended != null) return null;
    }
    // Remove C0/C1 controls and Unicode bidi controls after decoding. Keeping
    // this here gives both RFC 8187 and plain compatibility headers the same
    // display-safe title before it reaches storage or audit logs.
    return decoded.replace(/[\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '').trim() || null;
}
