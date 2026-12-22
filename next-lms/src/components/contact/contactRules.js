// Contact form rules (pure). They mirror POST /api/contact
// (docs/specs/phase1-public.md) so most mistakes are caught before sending;
// the server stays the authority and its field codes map back here.
import { contactStrings as s } from './strings';

export const LIMITS = { name: 100, email: 255, phone: 30, orgName: 150, message: 5000, messageMin: 5 };
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const PHONE = /^[0-9+\-\s()]{6,30}$/;
const REF = /^ERR-[A-Z0-9-]{1,40}$/i;

/** A 500-page reference (`?ref=ERR-…`) when it is well formed, otherwise null. */
export function parseRef(value) {
    const ref = typeof value === 'string' ? value.trim() : '';
    return REF.test(ref) ? ref.toUpperCase() : null;
}

/** The topic to preselect: `?topic=` when it is a real topic, technical for an error ref. */
export function initialTopic(topics, requested, ref) {
    const ids = new Set(topics.map((t) => t.id));
    if (requested && ids.has(requested)) return requested;
    if (ref && ids.has('technical')) return 'technical';
    return '';
}

export function initialMessage(ref) {
    return ref ? `${s.composed.reference}: ${ref}\n` : '';
}

/** The text sent as `message`: optional fields the API has no column for go first, as labelled lines. */
export function composeMessage(values) {
    const lines = [];
    if (values.phone?.trim()) lines.push(`${s.composed.phone}: ${values.phone.trim()}`);
    if (values.topic === 'organization') {
        if (values.orgName?.trim()) lines.push(`${s.composed.orgName}: ${values.orgName.trim()}`);
        if (values.learners) lines.push(`${s.composed.learners}: ${values.learners}`);
    }
    const body = String(values.message || '').trim();
    return lines.length ? `${lines.join('\n')}\n\n${body}` : body;
}

/** Client-side checks; returns { field: message } (empty when valid). */
export function validateContact(values) {
    const errors = {};
    const name = String(values.name || '').trim();
    const email = String(values.email || '').trim();
    const message = String(values.message || '').trim();
    if (!values.topic) errors.topic = s.errors.topic;
    if (!name) errors.name = s.errors.nameRequired;
    else if (name.length > LIMITS.name) errors.name = s.errors.nameTooLong;
    if (!email || email.length > LIMITS.email || !EMAIL.test(email)) errors.email = s.errors.email;
    if (values.phone?.trim() && !PHONE.test(values.phone.trim())) errors.phone = s.errors.phone;
    if (values.topic === 'organization') {
        if (!String(values.orgName || '').trim()) errors.orgName = s.errors.orgName;
        if (!values.learners) errors.learners = s.errors.learners;
    }
    if (message.length < LIMITS.messageMin) errors.message = s.errors.messageShort;
    else if (composeMessage(values).length > LIMITS.message) errors.message = s.errors.messageLong;
    if (!values.consent) errors.consent = s.errors.consent;
    return errors;
}

const FIELD_BY_CODE = {
    INVALID_TOPIC: ['topic', s.errors.topic],
    INVALID_NAME: ['name', s.errors.nameRequired],
    INVALID_EMAIL: ['email', s.errors.email],
    INVALID_MESSAGE: ['message', s.errors.messageShort],
    INVALID_SUBJECT: ['message', s.errors.messageLong],
};

/**
 * Turn an apiFetch failure into what the form shows:
 * { fields: { name: '…' } } for a field code (inline, B10.2), otherwise
 * { toast: '…' } (rate limit with the wait from Retry-After, network, server).
 */
export function mapContactError(error) {
    const code = String(error?.code || '');
    if (FIELD_BY_CODE[code]) {
        const [field, message] = FIELD_BY_CODE[code];
        return { fields: { [field]: message } };
    }
    if (error?.status === 429 || code === 'RATE_LIMITED') {
        const seconds = Number(error?.retryAfter);
        return { toast: s.toast.rateLimited(Number.isFinite(seconds) && seconds > 0 ? Math.max(1, Math.ceil(seconds / 60)) : 10) };
    }
    if (code === 'NETWORK_ERROR') return { toast: s.toast.network };
    return { toast: s.toast.failed };
}
