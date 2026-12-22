// Pure helpers for the admin e-book pages (unit-tested).

export const PAGE_SIZE = 20;
export const STATUS_FILTERS = ['', 'published', 'draft', 'hidden'];
export const VISIBILITIES = ['course_only', 'public_learners', 'hidden'];
export const PDF_MAX_BYTES = 100 * 1024 * 1024; // BOOK_MAX_PDF_MB default; the server checks its own limit
export const COVER_MAX_BYTES = 5 * 1024 * 1024; // BOOK_MAX_COVER_MB default
export const COVER_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
export const LIMITS = { title: 255, author: 255, category: 120, description: 5000 };
export const LANGUAGES = ['th', 'en'];

const ID = /^\d{1,12}$/;
export const isId = (value) => ID.test(String(value ?? ''));

/** Fields the API accepts from a form. pdfPath / pageCount / coverPath are never sent (server-only). */
const EDITABLE = ['title', 'author', 'description', 'category', 'visibility'];

export function emptyForm() {
    return { title: '', author: '', description: '', category: '', language: 'th', visibility: 'course_only', courseIds: [] };
}

export function formFromBook(book) {
    return {
        title: String(book?.title || ''),
        author: String(book?.author || ''),
        description: String(book?.description || ''),
        category: String(book?.category || ''),
        language: LANGUAGES.includes(book?.language) ? book.language : '',
        visibility: VISIBILITIES.includes(book?.visibility) ? book.visibility : 'course_only',
        courseIds: (Array.isArray(book?.courseIds) ? book.courseIds : []).map(Number).filter((n) => Number.isSafeInteger(n) && n > 0),
    };
}

/** JSON body for POST / PATCH: trimmed allow-listed fields only; language is th | en | null. */
export function bookPayload(form) {
    const out = {};
    for (const key of EDITABLE) {
        const value = typeof form?.[key] === 'string' ? form[key].trim() : '';
        out[key] = key === 'visibility' && !VISIBILITIES.includes(value) ? 'course_only' : value;
    }
    out.language = LANGUAGES.includes(form?.language) ? form.language : null;
    return out;
}

/** Inline errors for the editor (the server validates again). */
export function validateForm(form, t) {
    const errors = {};
    const title = String(form?.title || '').trim();
    const author = String(form?.author || '').trim();
    if (!title) errors.title = t.titleRequired;
    else if (title.length > LIMITS.title) errors.title = t.tooLong(LIMITS.title);
    if (!author) errors.author = t.authorRequired;
    else if (author.length > LIMITS.author) errors.author = t.tooLong(LIMITS.author);
    if (!LANGUAGES.includes(form?.language)) errors.language = t.languageRequired;
    if (String(form?.category || '').trim().length > LIMITS.category) errors.category = t.tooLong(LIMITS.category);
    if (String(form?.description || '').length > LIMITS.description) errors.description = t.tooLong(LIMITS.description);
    return errors;
}

export function sameIds(a, b) {
    const x = [...new Set((a || []).map(Number))].sort((m, n) => m - n);
    const y = [...new Set((b || []).map(Number))].sort((m, n) => m - n);
    return x.length === y.length && x.every((v, i) => v === y[i]);
}

export const fileExtension = (name) => {
    const match = /\.([A-Za-z0-9]{1,8})$/.exec(String(name || ''));
    return match ? `.${match[1].toLowerCase()}` : '';
};

/** "คู่มือพนักงานใหม่.pdf" → "คู่มือพนักงานใหม่" (prefills an empty title). */
export const titleFromFile = (name) => String(name || '').replace(/\.[^.]{1,8}$/, '').replace(/[_]+/g, ' ').trim().slice(0, LIMITS.title);

export function isPdfFile(file) {
    return Boolean(file) && (fileExtension(file.name) === '.pdf' || String(file.type).toLowerCase() === 'application/pdf');
}

export function isCoverFile(file) {
    return Boolean(file) && COVER_TYPES.includes(String(file.type).toLowerCase());
}

/** Row status for the list: hidden wins over the publish state (learners cannot see it either way). */
export function rowStatus(book) {
    if (book?.visibility === 'hidden') return 'hidden';
    return book?.status === 'published' ? 'published' : 'draft';
}

/** Filter + search on the client (the API returns the whole, owner-scoped list). */
export function filterBooks(books, { q = '', status = '' } = {}) {
    const needle = String(q || '').trim().toLocaleLowerCase('th');
    return (Array.isArray(books) ? books : []).filter((book) => {
        if (status && rowStatus(book) !== status) return false;
        if (!needle) return true;
        return `${book.title || ''} ${book.author || ''}`.toLocaleLowerCase('th').includes(needle);
    });
}

export function pageOf(rows, page, size = PAGE_SIZE) {
    const total = rows.length;
    const last = Math.max(1, Math.ceil(total / size));
    const current = Math.min(Math.max(1, Number(page) || 1), last);
    return { page: current, rows: rows.slice((current - 1) * size, current * size), total };
}

/** Delete is blocked while any course uses the book (Figma E1.1 / E3.1). */
export const deleteBlocked = (book) => (Array.isArray(book?.courseIds) ? book.courseIds.length : 0) > 0;

/** URL → list query; unknown values fall back to the defaults. */
export function parseListQuery(params) {
    const get = (key) => String((typeof params?.get === 'function' ? params.get(key) : params?.[key]) ?? '').trim();
    const status = get('status');
    const page = Number(get('page'));
    return {
        q: get('q').slice(0, 100),
        status: STATUS_FILTERS.includes(status) ? status : '',
        page: Number.isSafeInteger(page) && page > 0 ? page : 1,
    };
}

const TIME = new Intl.DateTimeFormat('th-TH', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'Asia/Bangkok' });
const DATE = new Intl.DateTimeFormat('th-TH', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'Asia/Bangkok' });
const DAY = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'Asia/Bangkok' });

/** "วันนี้ 09:12" · "เมื่อวาน" · "12 ต.ค. 69" (Figma E1.1 อัปเดต column). */
export function updatedText(value, now = new Date()) {
    const at = value ? new Date(value) : null;
    if (!at || Number.isNaN(at.getTime())) return '—';
    const day = DAY.format(at);
    if (day === DAY.format(now)) return `วันนี้ ${TIME.format(at)}`;
    if (day === DAY.format(new Date(now.getTime() - 86_400_000))) return 'เมื่อวาน';
    return DATE.format(at);
}

/** E2.4 file row meta: "21.8 MB · 128 หน้า" (size only when the API knows it). */
export function fileMetaText(book, pagesText) {
    const size = book?.fileSize === null || book?.fileSize === undefined ? null : Number(book.fileSize);
    return [Number.isFinite(size) && size >= 0 ? sizeText(size) : null, pagesText].filter(Boolean).join(' · ');
}

/** "12.4 MB" style sizes for file rows. */
export function sizeText(bytes) {
    const n = Number(bytes) || 0;
    if (n >= 1024 * 1024) return `${(n / (1024 * 1024)).toFixed(1).replace(/\.0$/, '')} MB`;
    if (n >= 1024) return `${Math.round(n / 1024)} KB`;
    return `${n} B`;
}
