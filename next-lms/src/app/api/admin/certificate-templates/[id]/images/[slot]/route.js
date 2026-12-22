import fs from 'node:fs/promises';
import path from 'node:path';
import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { codedError } from '@/lib/server/api-errors';

const slots = new Set(['background', 'signature']);
const storedRef = /^private:certificate-templates\/([0-9a-f-]{36}\.(?:png|jpg))$/;

export async function GET(request, { params }) {
    const { session, response } = await requireSession(request, { requireAdmin: true });
    if (response) return response;
    const { id: rawId, slot } = await params;
    if (!/^\d{1,15}$/.test(String(rawId)) || !slots.has(String(slot))) return codedError(404, 'NOT_FOUND', 'ไม่พบรูปแบบประกาศนียบัตร');
    const template = await prisma.certificateTemplate.findUnique({ where: { id: Number(rawId) }, select: { id: true, createdById: true, backgroundUrl: true, signatureUrl: true } });
    // Templates are organisation-wide admin configuration. Any administrator
    // may render an image; instructors are rejected by requireAdmin above.
    if (!template) return codedError(404, 'NOT_FOUND', 'ไม่พบรูปแบบประกาศนียบัตร');
    const ref = slot === 'background' ? template.backgroundUrl : template.signatureUrl;
    const match = storedRef.exec(String(ref || ''));
    if (!match) return codedError(404, 'IMAGE_NOT_FOUND', 'ไม่พบรูปภาพประกาศนียบัตร');
    const root = path.resolve(process.cwd(), 'private', 'certificate-templates');
    const file = path.resolve(root, match[1]);
    if (!file.startsWith(`${root}${path.sep}`)) return codedError(404, 'IMAGE_NOT_FOUND', 'ไม่พบรูปภาพประกาศนียบัตร');
    try {
        const content = await fs.readFile(file);
        return new NextResponse(content, { headers: { 'Content-Type': file.endsWith('.png') ? 'image/png' : 'image/jpeg', 'Cache-Control': 'private, no-store', 'X-Content-Type-Options': 'nosniff' } });
    } catch {
        return codedError(404, 'IMAGE_NOT_FOUND', 'ไม่พบรูปภาพประกาศนียบัตร');
    }
}
