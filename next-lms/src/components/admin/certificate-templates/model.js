// Pure helpers for certificate templates (unit tested).
// Positions are stored 0–1 (src/lib/certificates/templates.js); people edit 0–100 %.

import { c } from './strings';

export const FIELD_NAMES = ['recipient', 'course', 'date', 'hours', 'certificateNumber', 'qr', 'signature', 'signerName', 'signerTitle'];
/** Image fields scale by width; text fields by font size. */
export const WIDTH_FIELDS = new Set(['qr', 'signature']);
export const MAX_IMAGE = 5 * 1024 * 1024;
export const BUNDLED_IMAGE = /^\/images\/[A-Za-z0-9_-]+\.(?:png|jpe?g)$/;

const round1 = (n) => Math.round(n * 1000) / 10;
const sizeKey = (name) => (WIDTH_FIELDS.has(name) ? 'width' : 'size');

/** API fields (0–1) → editable strings in % ("50", "4.5"). Missing values use sensible defaults. */
export function positionsFrom(fields) {
    const out = {};
    for (const name of FIELD_NAMES) {
        const f = fields?.[name] || {};
        const size = f[sizeKey(name)];
        out[name] = {
            x: String(round1(typeof f.x === 'number' ? f.x : 0.5)),
            y: String(round1(typeof f.y === 'number' ? f.y : 0.5)),
            size: typeof size === 'number' ? String(round1(size)) : '',
        };
    }
    return out;
}

const parsePercent = (text) => {
    const raw = String(text ?? '').trim().replace(',', '.');
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(raw)) return null;
    const n = Number(raw);
    return n >= 0 && n <= 100 ? n : null;
};

/** Editable % strings → API fields (0–1); size / width only when filled. */
export function fieldsFrom(positions) {
    const out = {};
    for (const name of FIELD_NAMES) {
        const p = positions[name];
        const entry = { x: parsePercent(p.x) / 100, y: parsePercent(p.y) / 100 };
        const size = parsePercent(p.size);
        if (String(p.size ?? '').trim() !== '' && size !== null) entry[sizeKey(name)] = size / 100;
        out[name] = entry;
    }
    return out;
}

export function blankValues(defaults) {
    return {
        name: '',
        signerName: '',
        signerTitle: '',
        isDefault: false,
        positions: positionsFrom(defaults),
        backgroundUrl: null,
        signatureUrl: null,
    };
}

export function valuesFrom(template) {
    return {
        name: String(template?.name || ''),
        signerName: String(template?.signerName || ''),
        signerTitle: String(template?.signerTitle || ''),
        isDefault: Boolean(template?.isDefault),
        positions: positionsFrom(template?.fields),
        backgroundUrl: template?.backgroundUrl || null,
        signatureUrl: template?.signatureUrl || null,
    };
}

/** Errors keyed by `name`, `signerName`, `signerTitle`, `<field>.x|y|size`. */
export function validateTemplate(values) {
    const errors = {};
    const name = values.name.trim();
    if (!name || name.length > 120) errors.name = c.errName;
    if (!values.signerName.trim()) errors.signerName = c.errSignerRequired;
    else if (values.signerName.trim().length > 120) errors.signerName = c.errSigner;
    if (values.signerTitle.trim().length > 120) errors.signerTitle = c.errSigner;
    for (const field of FIELD_NAMES) {
        const p = values.positions[field];
        if (parsePercent(p.x) === null) errors[`${field}.x`] = c.errPercent;
        if (parsePercent(p.y) === null) errors[`${field}.y`] = c.errPercent;
        if (String(p.size ?? '').trim() !== '' && parsePercent(p.size) === null) errors[`${field}.size`] = c.errPercent;
    }
    return errors;
}

/**
 * Request body: JSON when no new image, otherwise multipart with the template
 * JSON in "template" plus "background" / "signature" files (the server
 * stores them and fills the URLs).
 */
export function requestBody(values, { background = null, signature = null } = {}) {
    const template = {
        name: values.name.trim(),
        signerName: values.signerName.trim() || null,
        signerTitle: values.signerTitle.trim() || null,
        isDefault: Boolean(values.isDefault),
        fields: fieldsFrom(values.positions),
    };
    if (!background && !signature) return template;
    const form = new FormData();
    form.append('template', JSON.stringify(template));
    if (background) form.append('background', background);
    if (signature) form.append('signature', signature);
    return form;
}

/** INVALID_TEMPLATE comes with `field` = the bad key; turn it into Thai. */
export function templateError(result) {
    const field = result?.error?.field;
    if (result?.error?.code === 'PAYLOAD_TOO_LARGE') return c.invalidField.too_large;
    if (result?.error?.code === 'INVALID_TEMPLATE' && field && c.invalidField[field]) return c.invalidField[field];
    return result?.error?.message || c.failed;
}

/** Marker drag / arrow nudge: clamp to 0–100 with one decimal. */
export function clampPercent(n) {
    const v = Math.min(100, Math.max(0, Number(n) || 0));
    return String(Math.round(v * 10) / 10);
}

export const isBundled = (url) => typeof url === 'string' && BUNDLED_IMAGE.test(url);
