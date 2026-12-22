import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { codedError } from '@/lib/server/api-errors';
import { articleSummary } from '@/lib/server/help-centre';
import { limitHelp } from '@/lib/server/help-rate-limit';
export async function GET(request, { params }) { const blocked = limitHelp(request); if (blocked) return blocked; const slug = String((await params).slug || ''); if (!/^[a-z0-9-]{1,120}$/i.test(slug)) return codedError(404, 'NOT_FOUND', 'Help category not found.'); const category = await prisma.helpCategory.findUnique({ where: { slug }, include: { articles: { where: { published: true }, orderBy: [{ sortOrder: 'asc' }, { id: 'asc' }] } } }); if (!category) return codedError(404, 'NOT_FOUND', 'Help category not found.'); return NextResponse.json({ category: { slug: category.slug, title: category.title, iconKey: category.iconKey, order: category.sortOrder }, articles: category.articles.map(articleSummary) }); }
