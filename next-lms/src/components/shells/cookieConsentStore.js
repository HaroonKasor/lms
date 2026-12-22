// Cookie consent storage (pure, no React). Same format, keys and schema
// version as the legacy CookieConsentBanner, so consents already given still
// count. A consent saved under another policy version is ignored, which
// re-prompts the visitor after a policy bump.
import {
    COOKIE_CONSENT_COOKIE_NAME,
    COOKIE_CONSENT_ID_STORAGE_KEY,
    COOKIE_CONSENT_MAX_AGE_SECONDS,
    COOKIE_CONSENT_SCHEMA_VERSION,
    COOKIE_CONSENT_STORAGE_KEY,
    normalizeConsentCategories,
    normalizeConsentChoice,
} from '@/lib/cookie-consent';

/** Opens the settings dialog (PublicShell footer default event). */
export const COOKIE_SETTINGS_EVENT = 'gsu:cookie-settings';
/** Older name, still dispatched by the landing footer and legacy pages. */
export const LEGACY_COOKIE_SETTINGS_EVENT = 'open-cookie-settings';
/** Fired after every save, with the payload as `detail` (legacy contract). */
export const CONSENT_UPDATED_EVENT = 'cookie-consent-updated';

export function parseConsent(raw, policyVersion) {
    if (!raw) return null;
    try {
        const parsed = typeof raw === 'string' ? JSON.parse(raw) : raw;
        if (!parsed || typeof parsed !== 'object') return null;
        if (Number(parsed.version) !== COOKIE_CONSENT_SCHEMA_VERSION) return null;
        if (String(parsed.policyVersion || '') !== String(policyVersion)) return null;
        return { ...parsed, choice: normalizeConsentChoice(parsed.choice), categories: normalizeConsentCategories(parsed.categories) };
    } catch {
        return null;
    }
}

export function choiceFor({ analytics, marketing }) {
    if (analytics && marketing) return 'all';
    if (!analytics && !marketing) return 'essential';
    return 'custom';
}

export function buildConsent({ analytics, marketing, source = 'banner_reject' }, { policyVersion, consentId = null, now = new Date() }) {
    const categories = { necessary: true, analytics: Boolean(analytics), marketing: Boolean(marketing) };
    return {
        consentId,
        version: COOKIE_CONSENT_SCHEMA_VERSION,
        policyVersion: String(policyVersion),
        choice: choiceFor(categories),
        timestamp: now.toISOString(),
        source,
        categories,
    };
}

function readCookie(doc) {
    const part = String(doc?.cookie || '')
        .split('; ')
        .find((item) => item.startsWith(`${COOKIE_CONSENT_COOKIE_NAME}=`));
    if (!part) return null;
    try {
        return decodeURIComponent(part.slice(COOKIE_CONSENT_COOKIE_NAME.length + 1));
    } catch {
        return null;
    }
}

/** The saved consent for this policy version (cookie first, then localStorage), or null. */
export function readConsent(policyVersion, { doc = globalThis.document, storage = safeStorage() } = {}) {
    const fromCookie = parseConsent(readCookie(doc), policyVersion);
    if (fromCookie) return fromCookie;
    try {
        return parseConsent(storage?.getItem(COOKIE_CONSENT_STORAGE_KEY), policyVersion);
    } catch {
        return null;
    }
}

export function writeConsent(payload, { doc = globalThis.document, storage = safeStorage(), secure = globalThis.location?.protocol === 'https:' } = {}) {
    const value = encodeURIComponent(JSON.stringify(payload));
    if (doc) doc.cookie = `${COOKIE_CONSENT_COOKIE_NAME}=${value}; Path=/; Max-Age=${COOKIE_CONSENT_MAX_AGE_SECONDS}; SameSite=Lax${secure ? '; Secure' : ''}`;
    try {
        storage?.setItem(COOKIE_CONSENT_STORAGE_KEY, JSON.stringify(payload));
    } catch {
        // Private mode or blocked storage: the cookie still holds the choice.
    }
}

/** A random, non-identifying id that links consent log rows from one browser. */
export function getConsentId(storage = safeStorage()) {
    try {
        const existing = String(storage?.getItem(COOKIE_CONSENT_ID_STORAGE_KEY) || '').trim();
        if (existing) return existing.slice(0, 64);
        const next = globalThis.crypto?.randomUUID ? globalThis.crypto.randomUUID() : `consent_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
        storage?.setItem(COOKIE_CONSENT_ID_STORAGE_KEY, next);
        return next;
    } catch {
        return null;
    }
}

/** Best-effort audit log (POST /api/cookie-consent); the choice works without it. */
export async function syncConsent(payload) {
    try {
        await fetch('/api/cookie-consent', {
            method: 'POST',
            credentials: 'same-origin',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ consent: payload }),
            keepalive: true,
        });
    } catch {
        // Logging only.
    }
}

function safeStorage() {
    try {
        return globalThis.localStorage || null;
    } catch {
        return null;
    }
}
