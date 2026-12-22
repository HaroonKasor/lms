import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { codedError } from '@/lib/server/api-errors';
import { limitHelp } from '@/lib/server/help-rate-limit';
export async function GET(request, { params }) { const blocked = limitHelp(request); if (blocked) return blocked; const slug = String((await params).slug || ''); if (!/^[a-z0-9-]{1,120}$/i.test(slug)) return codedError(404, 'NOT_FOUND', 'Help article not found.'); const article = await prisma.helpArticle.findFirst({ where: { slug, published: true }, include: { category: true } }); if (!article) return codedError(404, 'NOT_FOUND', 'Help article not found.'); return NextResponse.json({ article: { slug: article.slug, title: article.title, body: article.body, popular: article.popular, updatedAt: article.updatedAt, category: { slug: article.category.slug, title: article.category.title } } }); }
