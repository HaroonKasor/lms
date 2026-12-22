import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { articleSummary } from '@/lib/server/help-centre';
import { limitHelp } from '@/lib/server/help-rate-limit';
export async function GET(request) { const blocked = limitHelp(request); if (blocked) return blocked; const articles = await prisma.helpArticle.findMany({ where: { published: true, popular: true }, orderBy: [{ updatedAt: 'desc' }, { id: 'desc' }], take: 10 }); return NextResponse.json({ articles: articles.map(articleSummary) }); }
