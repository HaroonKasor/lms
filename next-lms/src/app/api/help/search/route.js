import { NextResponse } from 'next/server';
import { likeLiteral } from '@/lib/server/like';
import prisma from '@/lib/prisma';
import { codedError } from '@/lib/server/api-errors';
import { safeSnippet } from '@/lib/server/help-centre';
import { limitHelp } from '@/lib/server/help-rate-limit';
export async function GET(request) { const blocked = limitHelp(request); if (blocked) return blocked; const q = String(new URL(request.url).searchParams.get('q') || '').trim(); if (q.length < 2 || q.length > 100) return codedError(400, 'INVALID_QUERY', 'Search query must be 2 to 100 characters.', 'q'); const articles = await prisma.helpArticle.findMany({ where: { published: true, OR: [{ title: { contains: likeLiteral(q) } }, { body: { contains: likeLiteral(q) } }] }, include: { category: true }, take: 20, orderBy: { updatedAt: 'desc' } }); return NextResponse.json({ q, items: articles.map((item) => ({ slug: item.slug, title: item.title, ...safeSnippet(`${item.title}\n${item.body}`, q), category: { slug: item.category.slug, title: item.category.title } })) }); }
