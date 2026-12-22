import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import zlib from 'node:zlib';
import { isBodyTooLarge, readBodyBytes, readMultipartForm } from '@/lib/server/request-validation';
import { CERTIFICATE_LAYOUT, CERTIFICATE_SIGNATURE_IMAGE, CERTIFICATE_TEMPLATE_IMAGE } from '@/lib/certificate-layout';

export const TEMPLATE_FIELD_NAMES = ['recipient', 'course', 'date', 'hours', 'certificateNumber', 'qr', 'signature', 'signerName', 'signerTitle'];
const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
const MAX_DIMENSION = 8192;

function percent(value) {
    const number = Number.parseFloat(String(value || ''));
    return Number.isFinite(number) ? Math.min(1, Math.max(0, number / 100)) : 0.5;
}

export const DEFAULT_TEMPLATE_FIELDS = Object.freeze({
    recipient: { x: percent(CERTIFICATE_LAYOUT.recipient.left), y: percent(CERTIFICATE_LAYOUT.recipient.top), size: 0.045 },
    course: { x: percent(CERTIFICATE_LAYOUT.course.left), y: percent(CERTIFICATE_LAYOUT.course.top), size: 0.032 },
    date: { x: percent(CERTIFICATE_LAYOUT.date.left), y: percent(CERTIFICATE_LAYOUT.date.top), size: 0.021 },
    hours: { x: 0.5, y: 0.78, size: 0.02 },
    certificateNumber: { x: percent(CERTIFICATE_LAYOUT.certificateNo.left), y: 0.94, size: 0.014 },
    qr: { x: 0.89, y: 0.83, width: 0.1 },
    signature: { x: percent(CERTIFICATE_LAYOUT.signature.left), y: percent(CERTIFICATE_LAYOUT.signature.top), width: 0.18 },
    signerName: { x: 0.79, y: 0.91, size: 0.018 },
    signerTitle: { x: 0.79, y: 0.935, size: 0.014 },
});

export const DEFAULT_TEMPLATE_DATA = Object.freeze({
    name: 'GoSkillUp default certificate',
    backgroundUrl: CERTIFICATE_TEMPLATE_IMAGE,
    signatureUrl: CERTIFICATE_SIGNATURE_IMAGE,
    signerName: 'GoSkillUp',
    signerTitle: 'Learning & Development',
    headingText: 'ประกาศนียบัตร',
    showHours: true,
    numberFormat: '{number}',
    fields: DEFAULT_TEMPLATE_FIELDS,
    isDefault: true,
});

// QA round 2 F20: template images may only be our own stored uploads or the
// bundled defaults, never an external URL, file: URL or a path with "..".
const STORED_TEMPLATE_IMAGE = /^private:certificate-templates\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(?:png|jpg)$/;
const BUNDLED_TEMPLATE_IMAGE = /^\/images\/[A-Za-z0-9_-]+\.(?:png|jpe?g)$/;

export function isAllowedTemplateImageRef(value) {
    const ref = String(value || '');
    return STORED_TEMPLATE_IMAGE.test(ref) || BUNDLED_TEMPLATE_IMAGE.test(ref);
}

// A polyglot (valid image header followed by markup) must not be stored.
const MARKUP = /<(?:!doctype|html|head|body|script|svg|iframe|object|embed|meta|\?xml)\b/i;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

/** Walks every PNG chunk (length, type, CRC); the file must end exactly at IEND. */
function pngInfo(buffer) {
    if (buffer.length < 33 || !buffer.subarray(0, 8).equals(PNG_SIGNATURE)) return null;
    let offset = 8;
    let first = true;
    while (offset + 12 <= buffer.length) {
        const length = buffer.readUInt32BE(offset);
        const type = buffer.toString('latin1', offset + 4, offset + 8);
        const end = offset + 12 + length;
        if (!/^[A-Za-z]{4}$/.test(type) || end > buffer.length) return null;
        if (zlib.crc32(buffer.subarray(offset + 4, offset + 8 + length)) !== buffer.readUInt32BE(offset + 8 + length)) return null;
        if (first && (type !== 'IHDR' || length !== 13)) return null;
        first = false;
        if (type === 'IEND') return end === buffer.length ? { width: buffer.readUInt32BE(16), height: buffer.readUInt32BE(20), extension: 'png' } : null;
        offset = end;
    }
    return null;
}

/** Walks JPEG segments to the frame header; the file must end with EOI. */
function jpegInfo(buffer) {
    if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8 || buffer[2] !== 0xff) return null;
    if (buffer[buffer.length - 2] !== 0xff || buffer[buffer.length - 1] !== 0xd9) return null;
    for (let offset = 2; offset + 9 < buffer.length;) {
        if (buffer[offset] !== 0xff) return null;
        const marker = buffer[offset + 1];
        if (marker === 0xff) { offset += 1; continue; }
        const length = buffer.readUInt16BE(offset + 2);
        if (length < 2 || offset + 2 + length > buffer.length) return null;
        if (marker >= 0xc0 && marker <= 0xc3) return { width: buffer.readUInt16BE(offset + 7), height: buffer.readUInt16BE(offset + 5), extension: 'jpg' };
        if (marker === 0xda) return null;
        offset += length + 2;
    }
    return null;
}

export function imageInfo(buffer, mime) {
    if (MARKUP.test(buffer.toString('latin1'))) return null;
    if (mime === 'image/png') return pngInfo(buffer);
    if (mime === 'image/jpeg') return jpegInfo(buffer);
    return null;
}

export function validateTemplateFields(value) {
    if (!value || Array.isArray(value) || typeof value !== 'object') return null;
    const fields = {};
    for (const name of TEMPLATE_FIELD_NAMES) {
        const field = value[name];
        if (!field || Array.isArray(field) || typeof field !== 'object') return null;
        const normalized = {};
        for (const key of ['x', 'y', 'width', 'size']) {
            if (field[key] === undefined) continue;
            if (typeof field[key] !== 'number' || !Number.isFinite(field[key]) || field[key] < 0 || field[key] > 1) return null;
            normalized[key] = field[key];
        }
        if (typeof normalized.x !== 'number' || typeof normalized.y !== 'number') return null;
        fields[name] = normalized;
    }
    return fields;
}

export function validateTemplateInput(input, { partial = false } = {}) {
    if (!input || Array.isArray(input) || typeof input !== 'object') return { error: 'body' };
    const allowed = new Set(['name', 'fields', 'signerName', 'signerTitle', 'headingText', 'showHours', 'numberFormat', 'backgroundUrl', 'signatureUrl', 'isDefault']);
    for (const key of Object.keys(input)) if (!allowed.has(key)) return { error: key };
    const data = {};
    if (!partial || Object.hasOwn(input, 'name')) {
        if (typeof input.name !== 'string' || !input.name.trim() || input.name.trim().length > 120) return { error: 'name' };
        data.name = input.name.trim();
    }
    if (!partial || Object.hasOwn(input, 'fields')) {
        const fields = validateTemplateFields(input.fields);
        if (!fields) return { error: 'fields' };
        data.fields = fields;
    }
    for (const key of ['signerName', 'signerTitle', 'backgroundUrl', 'signatureUrl']) {
        if (!Object.hasOwn(input, key)) continue;
        if (input[key] !== null && (typeof input[key] !== 'string' || input[key].trim().length > (key.endsWith('Url') ? 500 : 120))) return { error: key };
        data[key] = input[key]?.trim() || null;
        if (key.endsWith('Url') && data[key] !== null && !isAllowedTemplateImageRef(data[key])) return { error: key };
    }
    if (Object.hasOwn(input, 'headingText')) {
        if (input.headingText !== null && (typeof input.headingText !== 'string' || input.headingText.trim().length > 200)) return { error: 'headingText' };
        data.headingText = input.headingText?.trim() || null;
    }
    if (Object.hasOwn(input, 'showHours')) {
        if (typeof input.showHours !== 'boolean') return { error: 'showHours' };
        data.showHours = input.showHours;
    }
    if (Object.hasOwn(input, 'numberFormat')) {
        if (typeof input.numberFormat !== 'string' || input.numberFormat.length < 1 || input.numberFormat.length > 120 || !/^(?:[^{}]|\{number\}|\{year\})+$/.test(input.numberFormat) || !input.numberFormat.includes('{number}')) return { error: 'numberFormat' };
        data.numberFormat = input.numberFormat;
    }
    if (Object.hasOwn(input, 'isDefault')) {
        if (typeof input.isDefault !== 'boolean') return { error: 'isDefault' };
        data.isDefault = input.isDefault;
    }
    return { data };
}

export async function saveTemplateImage(file) {
    if (!file || typeof file === 'string' || !['image/png', 'image/jpeg'].includes(file.type) || file.size > MAX_IMAGE_BYTES) return null;
    const buffer = Buffer.from(await file.arrayBuffer());
    const info = imageInfo(buffer, file.type);
    if (!info || !info.width || !info.height || info.width > MAX_DIMENSION || info.height > MAX_DIMENSION) return null;
    const directory = path.join(process.cwd(), 'private', 'certificate-templates');
    await fs.mkdir(directory, { recursive: true });
    const name = `${crypto.randomUUID()}.${info.extension}`;
    await fs.writeFile(path.join(directory, name), buffer, { flag: 'wx' });
    return `private:certificate-templates/${name}`;
}

export async function readTemplateRequest(request) {
    if (String(request.headers.get('content-type') || '').toLowerCase().startsWith('multipart/form-data')) {
        // Two images at most plus the template JSON (QA round 2 F10).
        const multipart = await readMultipartForm(request, 2 * MAX_IMAGE_BYTES + 64 * 1024);
        if (multipart.response) return { error: multipart.response.status === 413 ? 'too_large' : 'body' };
        const form = multipart.form;
        const raw = form.get('template');
        if (typeof raw !== 'string') return { error: 'body' };
        try {
            const input = JSON.parse(raw);
            for (const [name, key] of [['background', 'backgroundUrl'], ['signature', 'signatureUrl']]) {
                const file = form.get(name);
                if (!file) continue;
                if (file.size > MAX_IMAGE_BYTES) return { error: 'too_large' };
                const stored = await saveTemplateImage(file);
                if (!stored) return { error: name };
                input[key] = stored;
            }
            return { input };
        } catch { return { error: 'body' }; }
    }
    try {
        const bytes = await readBodyBytes(request, 64 * 1024);
        return { input: JSON.parse(new TextDecoder('utf-8').decode(bytes)) };
    } catch (error) { return { error: isBodyTooLarge(error) ? 'too_large' : 'body' }; }
}

export async function ensureDefaultCertificateTemplate(prisma, createdById = null) {
    const current = await prisma.certificateTemplate.findFirst({ where: { isDefault: true }, orderBy: { id: 'asc' } });
    if (current) return current;
    return prisma.certificateTemplate.create({ data: { ...DEFAULT_TEMPLATE_DATA, createdById } });
}
