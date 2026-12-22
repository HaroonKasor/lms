import { readFile } from 'fs/promises';
import path from 'path';
import prisma from '@/lib/prisma';
import { STORED_COVER, sniffImageType } from '@/lib/course-authoring/cover-url';

const EXTENSION_TYPE = { png: 'image/png', jpg: 'image/jpeg', webp: 'image/webp' };

function notFound() {
    return new Response(null, { status: 404, headers: { 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' } });
}

/**
 * GET /api/course-covers/:org/:file — an uploaded course cover (4b item 3).
 * Only files a course actually references are served (uploads never saved
 * stay private and are removed by scripts/cleanup-cover-orphans.mjs). The
 * content type comes from the file's magic bytes and must match its
 * extension; nosniff; cached as immutable (the name is a random UUID).
 */
export async function GET(_request, { params }) {
    const { org, file } = await params;
    const stored = `storage/course-covers/${org}/${file}`;
    const match = stored.match(STORED_COVER);
    if (!match) return notFound();
    const used = await prisma.course.findFirst({ where: { coverImagePath: stored }, select: { id: true } });
    if (!used) return notFound();
    const root = path.resolve(process.cwd(), 'storage', 'course-covers');
    const target = path.resolve(root, match[1], match[2]);
    if (!target.startsWith(`${root}${path.sep}`)) return notFound();
    let bytes;
    try {
        bytes = await readFile(target);
    } catch {
        return notFound();
    }
    const type = sniffImageType(bytes);
    if (!type || type !== EXTENSION_TYPE[match[2].split('.').pop()]) return notFound();
    return new Response(bytes, {
        status: 200,
        headers: {
            'Content-Type': type,
            'Content-Length': String(bytes.length),
            'X-Content-Type-Options': 'nosniff',
            'Content-Security-Policy': "default-src 'none'; sandbox",
            'Cache-Control': 'public, max-age=31536000, immutable',
        },
    });
}
