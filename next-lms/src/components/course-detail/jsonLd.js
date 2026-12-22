// schema.org Course for /courses/[id]. Built only from plain-text fields,
// then serialised with every character that could close or open markup
// escaped, so a course title like "</script><script>…" stays inert text.

import { plainText } from './format';

/** JSON → string safe inside <script type="application/ld+json">. */
export function serializeJsonLd(value) {
    return JSON.stringify(value)
        .replace(/</g, '\\u003c')
        .replace(/>/g, '\\u003e')
        .replace(/&/g, '\\u0026')
        // U+2028 / U+2029 via split/join: a literal one inside a regex breaks the bundler.
        .split(String.fromCharCode(0x2028)).join('\\u2028')
        .split(String.fromCharCode(0x2029)).join('\\u2029');
}

export function courseJsonLd(course, { siteUrl = null } = {}) {
    const id = Number(course?.id);
    const data = {
        '@context': 'https://schema.org',
        '@type': 'Course',
        name: plainText(course?.title, 200),
        description: plainText(course?.outcomeLine || course?.description, 300),
        inLanguage: course?.language === 'en' ? 'en' : 'th',
        provider: { '@type': 'Organization', name: 'GoSkillUp' },
        isAccessibleForFree: true,
    };
    if (siteUrl && Number.isInteger(id) && id > 0) data.url = `${siteUrl}/courses/${id}`;
    const instructors = (course?.instructors || []).map((person) => plainText(person?.name, 120)).filter(Boolean);
    if (instructors.length) data.instructor = instructors.map((name) => ({ '@type': 'Person', name }));
    if (Number(course?.ratingCount) > 0) {
        data.aggregateRating = {
            '@type': 'AggregateRating',
            ratingValue: Number(Number(course.ratingAvg).toFixed(1)),
            ratingCount: Number(course.ratingCount),
            bestRating: 5,
            worstRating: 1,
        };
    }
    return data;
}

/** Absolute site origin from config (never from the request's Host header). */
export function siteOrigin() {
    const raw = process.env.NEXT_PUBLIC_APP_URL || process.env.APP_URL || '';
    try {
        const url = new URL(raw);
        return url.protocol === 'https:' || url.protocol === 'http:' ? url.origin : null;
    } catch {
        return null;
    }
}
