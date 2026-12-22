import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { hasMailConfig } from '@/lib/server/mailer';
import { access, constants } from 'node:fs/promises';
export async function GET(request) { const { response } = await requireSession(request, { requireAdmin: true }); if (response) return response; const checks = { database: false, mail: Boolean(hasMailConfig()), ai: Boolean(String(process.env.AI_PROVIDER || '').trim()), chromium: false, storage: false }; try { await prisma.$queryRaw`SELECT 1`; checks.database = true; } catch {} try { await import('playwright'); checks.chromium = true; } catch {} try { await access(process.cwd(), constants.W_OK); checks.storage = true; } catch {} return NextResponse.json({ status: Object.values(checks).every(Boolean) ? 'ok' : 'degraded', checks }, { headers: { 'Cache-Control': 'no-store' } }); }
