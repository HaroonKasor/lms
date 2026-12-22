import { NextResponse } from 'next/server';
import { readMultipartForm } from '@/lib/server/request-validation';
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import { requireSession } from '@/lib/server/auth';
import { codedError } from '@/lib/server/api-errors';
import { sniffImageType } from '@/lib/course-authoring/cover-url';

export const runtime = 'nodejs';

// Security review H1 (stored XSS through an SVG upload). The type comes from
// the file's magic bytes only (same validator as /api/me/avatar), never from
// the client's multipart type or file name; the extension is derived from it.
// PNG, JPEG and WebP only: no SVG, so no script can be stored or served.
const EXTENSION_BY_TYPE = Object.freeze({ 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp' });
// Served bytes are user content: no sniffing, no script, no plugins, no framing.
const UPLOAD_RESPONSE_HEADERS = Object.freeze({
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; sandbox",
    'Cross-Origin-Resource-Policy': 'same-origin',
});

const MAX_FILE_SIZE = 5 * 1024 * 1024; // 5MB
const DEFAULT_UPLOAD_DIR = path.join(process.cwd(), 'public', 'uploads', 'courses');
const FALLBACK_COURSE_IMAGE = path.join(process.cwd(), 'public', 'course.png');
const FALLBACK_AVATAR_IMAGE = path.join(process.cwd(), 'public', 'images', 'default-avatar.svg');

function getUploadRoots() {
    const envRoot = String(process.env.UPLOADS_DIR || '').trim();
    const roots = [
        envRoot ? path.resolve(envRoot) : null,
        path.resolve(DEFAULT_UPLOAD_DIR),
        path.resolve(path.join(process.cwd(), 'public', 'uploads')),
        path.resolve(path.join(process.cwd(), 'uploads')),
    ].filter(Boolean);
    return Array.from(new Set(roots));
}

function sanitizeFileName(value) {
    const raw = String(value || '').trim();
    if (!raw) return null;
    let decoded = raw;
    try {
        decoded = decodeURIComponent(raw);
    } catch {
        decoded = raw;
    }
    const base = path.basename(decoded);
    if (!base || base === '.' || base === '..') return null;
    if (!/^[a-zA-Z0-9._-]+$/.test(base)) return null;
    return base;
}

/** Only names this route could have written are looked up (no .svg/.html/...). */
const SERVABLE_NAME = /\.(png|jpe?g|webp)$/i;

/** Our own static fallbacks (trusted files, not uploads). */
function fallbackContentType(filePath) {
    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.png') return 'image/png';
    if (ext === '.svg') return 'image/svg+xml';
    return null;
}

function toPublicImageUrl(fileName) {
    return `/api/uploads/image?file=${encodeURIComponent(fileName)}`;
}

function resolveExistingImagePath(fileName) {
    const roots = getUploadRoots();
    for (const root of roots) {
        const uploadRoot = path.resolve(root);
        const filePath = path.resolve(uploadRoot, fileName);
        if (!filePath.startsWith(`${uploadRoot}${path.sep}`)) continue;
        if (fs.existsSync(filePath)) {
            return filePath;
        }
    }
    return null;
}

function chooseFallbackPath(fileName) {
    const safeName = String(fileName || '').toLowerCase();
    const preferredFallback = safeName.startsWith('avatar-') ? FALLBACK_AVATAR_IMAGE : FALLBACK_COURSE_IMAGE;
    if (fs.existsSync(preferredFallback)) return preferredFallback;
    if (fs.existsSync(FALLBACK_COURSE_IMAGE)) return FALLBACK_COURSE_IMAGE;
    if (fs.existsSync(FALLBACK_AVATAR_IMAGE)) return FALLBACK_AVATAR_IMAGE;
    return null;
}

export async function GET(request) {
    try {
        const { response } = await requireSession(request);
        if (response) return response;

        const fileName = sanitizeFileName(request.nextUrl.searchParams.get('file'));
        if (!fileName) {
            return NextResponse.json({ error: 'Invalid file name' }, { status: 400 });
        }

        // An upload is served only when its bytes really are PNG/JPEG/WebP,
        // with the sniffed type (never the stored extension). Anything else,
        // e.g. an SVG stored before H1 was fixed, gets the static fallback.
        const uploadPath = SERVABLE_NAME.test(fileName) ? resolveExistingImagePath(fileName) : null;
        if (uploadPath) {
            const buffer = fs.readFileSync(uploadPath);
            const sniffed = sniffImageType(buffer.subarray(0, 16));
            if (sniffed) {
                return new NextResponse(buffer, {
                    headers: {
                        ...UPLOAD_RESPONSE_HEADERS,
                        'Content-Type': sniffed,
                        'Content-Disposition': `inline; filename="${fileName}"`,
                        'Cache-Control': 'private, max-age=604800',
                    },
                });
            }
        }

        const fallbackPath = chooseFallbackPath(fileName);
        const fallbackType = fallbackPath ? fallbackContentType(fallbackPath) : null;
        if (!fallbackType) return NextResponse.json({ error: 'File not found' }, { status: 404 });
        return new NextResponse(fs.readFileSync(fallbackPath), {
            headers: {
                ...UPLOAD_RESPONSE_HEADERS,
                'Content-Type': fallbackType,
                'Cache-Control': 'public, max-age=86400',
            },
        });
    } catch (error) {
        console.error('[uploads/image/GET] failed', error);
        return NextResponse.json({ error: 'Load image failed' }, { status: 500 });
    }
}

export async function POST(request) {
    try {
        const { response } = await requireSession(request, { requireAdmin: true, allowInstructor: true });
        if (response) return response;

        const contentType = request.headers.get('content-type') || '';
        if (!contentType.toLowerCase().startsWith('multipart/form-data')) {
            return NextResponse.json({ error: 'Content-Type must be multipart/form-data' }, { status: 400 });
        }

        // Streaming size cap before parsing (QA round 2 F10).
        const multipart = await readMultipartForm(request, MAX_FILE_SIZE + 64 * 1024);
        if (multipart.response) return multipart.response;
        const formData = multipart.form;
        const file = formData.get('file');

        if (!file || typeof file === 'string') {
            return NextResponse.json({ error: 'No file uploaded' }, { status: 400 });
        }

        if (file.size > MAX_FILE_SIZE) {
            return codedError(413, 'IMAGE_TOO_LARGE', 'รูปภาพต้องมีขนาดไม่เกิน 5 MB', 'file');
        }

        const buffer = Buffer.from(await file.arrayBuffer());
        if (buffer.length > MAX_FILE_SIZE) return codedError(413, 'IMAGE_TOO_LARGE', 'รูปภาพต้องมีขนาดไม่เกิน 5 MB', 'file');
        const sniffed = sniffImageType(buffer.subarray(0, 16));
        const extension = sniffed ? EXTENSION_BY_TYPE[sniffed] : null;
        if (!extension) {
            return codedError(400, 'IMAGE_CONTENT', 'รองรับเฉพาะไฟล์รูปภาพ PNG, JPEG หรือ WebP', 'file');
        }
        const fileName = `${Date.now()}-${crypto.randomUUID()}${extension}`;

        // Still under public/uploads/courses (the production volume); moving it
        // out of public/ needs a new volume, see docs/specs/media.md (H1 note).
        fs.mkdirSync(DEFAULT_UPLOAD_DIR, { recursive: true });
        fs.writeFileSync(path.join(DEFAULT_UPLOAD_DIR, fileName), buffer, { flag: 'wx' });

        return NextResponse.json({
            success: true,
            fileName,
            url: toPublicImageUrl(fileName),
        });
    } catch (error) {
        console.error('[uploads/image/POST] failed', error);
        return NextResponse.json({ error: 'Upload failed' }, { status: 500 });
    }
}
