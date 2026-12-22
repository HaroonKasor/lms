// Pure helpers for the certificate pages. Exported for tests.
import { c } from './strings';

/** Verify codes are opaque URL-safe tokens; anything else is not a code. */
export const CODE = /^[A-Za-z0-9_-]{4,128}$/;

export function isCode(value) {
    return typeof value === 'string' && CODE.test(value);
}

/** render-data sends HTML-escaped strings; React escapes again, so undo the five entities once. */
export function unescapeHtml(value) {
    return String(value ?? '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, '&');
}

/** Public verify page for a code, on this site. */
export function verifyUrl(code, origin) {
    return `${String(origin || '').replace(/\/+$/, '')}/verify/${encodeURIComponent(code)}`;
}

/** Share targets for the B3.1c menu. Every URL is built here, never taken from data. */
export function shareTargets(url, title) {
    const u = encodeURIComponent(url);
    return {
        line: `https://social-plugins.line.me/lineit/share?url=${u}`,
        linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${u}`,
        email: `mailto:?subject=${encodeURIComponent(c.emailSubject(title))}&body=${encodeURIComponent(c.emailBody(url))}`,
    };
}

/**
 * GET /api/certificates items → { certificates, pending }. Only the fields the
 * page uses are kept (the API also sends the whole enrolment and course row).
 * Path certificates (learningPathId) go to the path tab.
 */
export function splitCertificates(items) {
    const certificates = [];
    const pending = [];
    for (const item of Array.isArray(items) ? items : []) {
        if (item?.status === 'pending' && item?.reasonCode === 'QUESTIONNAIRE_REQUIRED') {
            const courseId = Number(item.courseId);
            if (Number.isInteger(courseId) && courseId > 0) pending.push({ courseId, courseName: String(item.courseName || '') });
            continue;
        }
        if (item?.status !== 'issued' || !isCode(item?.verifyCode)) continue;
        const isPath = Boolean(item.learningPathId);
        certificates.push({
            code: item.verifyCode,
            kind: isPath ? 'path' : 'course',
            title: String((isPath ? item.learningPath?.title || item.pathName : item.courseName) || ''),
            recipientName: String(item.recipientName || ''),
            issuedAt: item.issuedAt || null,
            courseId: item.courseId ? Number(item.courseId) : null,
            courseCount: isPath && Array.isArray(item.learningPath?.courses) ? item.learningPath.courses.length : null,
        });
    }
    return { certificates, pending };
}

/** Buddhist-era year of an ISO date, or null. */
export function beYear(iso) {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? null : d.getFullYear() + 543;
}

export function filterCertificates(list, { kind, year, courseId }) {
    return list.filter(
        (cert) => cert.kind === kind && (!year || String(beYear(cert.issuedAt)) === year) && (!courseId || String(cert.courseId) === courseId),
    );
}

/** Decimal hours → "2 ชม. 05 นาที". */
export function formatHours(hours) {
    const total = Math.round((Number(hours) || 0) * 60);
    if (total <= 0) return '';
    return c.hoursText(Math.floor(total / 60), total % 60);
}

/**
 * Download the PDF. 503 PDF_UNAVAILABLE → the print view instead.
 * Returns { kind: 'downloaded' | 'fallback' | 'fallback-blocked' | 'error', message? }.
 */
export async function downloadCertificatePdf(code, { fetchImpl = fetch, openWindow = openTab, saveBlob = saveBlobAs } = {}) {
    if (!isCode(code)) return { kind: 'error', message: c.pdfFailed };
    let response;
    try {
        response = await fetchImpl(`/api/certificates/${encodeURIComponent(code)}/pdf`, { credentials: 'same-origin' });
    } catch {
        return { kind: 'error', message: c.pdfFailed };
    }
    if (response.ok) {
        saveBlob(await response.blob(), `certificate-${code}.pdf`);
        return { kind: 'downloaded' };
    }
    let errorCode = '';
    let serverMessage = '';
    try {
        const body = await response.json();
        errorCode = body?.error?.code || '';
        // The backend's own Thai text wins over a fallback (ui rules §6).
        if (typeof body?.error?.message === 'string' && /[฀-๿]/.test(body.error.message)) serverMessage = body.error.message;
    } catch {
        // not JSON
    }
    if (response.status === 503 || errorCode === 'PDF_UNAVAILABLE') {
        const opened = openWindow(`/certificates/${encodeURIComponent(code)}?print=1`);
        return opened === null ? { kind: 'fallback-blocked', message: c.pdfPopupBlocked } : { kind: 'fallback', message: c.pdfFallback };
    }
    if (response.status === 429) return { kind: 'error', message: serverMessage || c.pdfRateLimited };
    if (response.status === 409) return { kind: 'error', message: serverMessage || c.pdfUnavailable };
    return { kind: 'error', message: c.pdfFailed };
}

/** Same-site tab; `noopener` would make window.open return null, so cut the opener by hand. */
function openTab(url) {
    const tab = window.open(url, '_blank');
    if (tab) tab.opener = null;
    return tab;
}

function saveBlobAs(blob, fileName) {
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
}
