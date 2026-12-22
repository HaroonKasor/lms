import { NextResponse } from 'next/server';
import { randomBytes } from 'node:crypto';
import prisma from '@/lib/prisma';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { codedError } from '@/lib/server/api-errors';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import {
    getCategoryDetailMapByIds,
    getCategorySortOrderMap,
    setCategoryDetail,
    setCategorySortOrder,
} from '@/lib/server/category-detail-db';

const CODE = /^[A-Z0-9_-]{1,50}$/;

function slugify(value) {
    return String(value || '')
        .toLowerCase()
        .trim()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-+|-+$/g, '')
        .slice(0, 120);
}

function mapCategory(category, detail = '', sortOrder = 0, courseCount = 0) {
    const text = String(detail || '').trim();
    return {
        ...category,
        codeName: category.code || '',
        detail: text,
        categoryDetail: text,
        description: text,
        sortOrder,
        courseCount,
        isPublic: Boolean(category.isActive),
    };
}

const bad = (code, message, field, status = 400) => codedError(status, code, message, field);

/**
 * A code unique in the organization. Thai (non-ASCII) names have no usable
 * slug, so they get CAT-<random>; a taken code gets -2, -3, … (4b item 5).
 */
async function uniqueCode(organizationId, base, excludeId = null) {
    const root = (base || `CAT-${randomBytes(3).toString('hex').toUpperCase()}`).slice(0, 44);
    for (let n = 1; n < 50; n += 1) {
        const candidate = n === 1 ? root : `${root}-${n}`;
        const taken = await prisma.category.findFirst({ where: { organization_id: organizationId, code: candidate, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true } });
        if (!taken) return candidate;
    }
    return `CAT-${randomBytes(4).toString('hex').toUpperCase()}`;
}

async function uniqueSlug(organizationId, base, excludeId = null) {
    const root = (base || `category-${randomBytes(3).toString('hex')}`).slice(0, 110);
    for (let n = 1; n < 50; n += 1) {
        const candidate = n === 1 ? root : `${root}-${n}`;
        const taken = await prisma.category.findFirst({ where: { organization_id: organizationId, slug: candidate, ...(excludeId ? { id: { not: excludeId } } : {}) }, select: { id: true } });
        if (!taken) return candidate;
    }
    return `category-${randomBytes(4).toString('hex')}`;
}

/** Validates the writable fields present in the body (partial for PUT). */
function readFields(body, { partial }) {
    const out = {};
    const nameRaw = body.categoryName ?? body.name;
    if (nameRaw !== undefined || !partial) {
        if (typeof nameRaw !== 'string' || !nameRaw.trim() || nameRaw.trim().length > 255) return { error: bad('INVALID_NAME', 'ชื่อหมวดหมู่ต้องมี 1–255 ตัวอักษร', 'name') };
        out.name = nameRaw.trim();
    }
    const codeRaw = body.codeName ?? body.code;
    if (codeRaw !== undefined && codeRaw !== null && codeRaw !== '') {
        const code = String(codeRaw).trim().toUpperCase();
        if (!CODE.test(code)) return { error: bad('INVALID_CODE', 'รหัสหมวดหมู่ใช้ได้เฉพาะ A–Z 0–9 - _ ไม่เกิน 50 ตัว', 'code') };
        out.code = code;
    }
    const parentRaw = body.mainCategory ?? body.parentId;
    if (parentRaw !== undefined) {
        if (parentRaw === null || parentRaw === '') out.parentId = null;
        else if (!Number.isSafeInteger(Number(parentRaw)) || Number(parentRaw) <= 0) return { error: bad('INVALID_PARENT', 'หมวดหมู่หลักไม่ถูกต้อง', 'parentId') };
        else out.parentId = Number(parentRaw);
    }
    const activeRaw = body.isPublic ?? body.isActive;
    if (activeRaw !== undefined) {
        if (typeof activeRaw !== 'boolean') return { error: bad('INVALID_ACTIVE', 'isActive ต้องเป็น true/false', 'isActive') };
        out.isActive = activeRaw;
    } else if (!partial) out.isActive = true;
    const detailRaw = body.description ?? body.categoryDetail ?? body.detail;
    if (detailRaw !== undefined) {
        if (detailRaw !== null && (typeof detailRaw !== 'string' || detailRaw.length > 5000)) return { error: bad('INVALID_DESCRIPTION', 'คำอธิบายต้องไม่เกิน 5000 ตัวอักษร', 'description') };
        out.description = detailRaw ?? '';
    }
    if (body.sortOrder !== undefined) {
        if (!Number.isInteger(body.sortOrder) || body.sortOrder < 0 || body.sortOrder > 1_000_000) return { error: bad('INVALID_SORT_ORDER', 'ลำดับต้องเป็นจำนวนเต็ม 0 ขึ้นไป', 'sortOrder') };
        out.sortOrder = body.sortOrder;
    }
    return { fields: out };
}

async function parentError(organizationId, parentId, selfId = null) {
    if (parentId === null || parentId === undefined) return null;
    if (selfId && parentId === selfId) return bad('INVALID_PARENT', 'หมวดหมู่เป็นหมวดหลักของตัวเองไม่ได้', 'parentId');
    const parent = await prisma.category.findFirst({ where: { id: parentId, organization_id: organizationId }, select: { id: true } });
    return parent ? null : bad('PARENT_NOT_FOUND', 'ไม่พบหมวดหมู่หลัก', 'parentId', 404);
}

async function respondCategory(organizationId, id, status = 200, key = 'category') {
    const category = await prisma.category.findFirst({ where: { id, organization_id: organizationId } });
    const [detail, order, count] = await Promise.all([
        getCategoryDetailMapByIds([id], organizationId),
        getCategorySortOrderMap([id], organizationId),
        prisma.course.count({ where: { categoryId: id, organization_id: organizationId } }),
    ]);
    return NextResponse.json({ success: true, [key]: mapCategory(category, detail.get(id), order.get(id) || 0, count) }, { status });
}

/** GET /api/categories — all categories, by sortOrder, with courseCount. */
export async function GET(request) {
    try {
        const { response } = await requireSession(request);
        if (response) return response;
        const organizationId = await ensureDefaultOrganization();
        const categories = await prisma.category.findMany({ where: { organization_id: organizationId } });
        const ids = categories.map((item) => Number(item.id));
        const [detailMap, orderMap, counts] = await Promise.all([
            getCategoryDetailMapByIds(ids, organizationId),
            getCategorySortOrderMap(ids, organizationId),
            prisma.course.groupBy({ by: ['categoryId'], where: { organization_id: organizationId, categoryId: { not: null } }, _count: { _all: true } }),
        ]);
        const countMap = new Map(counts.map((row) => [Number(row.categoryId), row._count._all]));
        const rows = categories
            .map((category) => mapCategory(category, detailMap.get(Number(category.id)), orderMap.get(Number(category.id)) || 0, countMap.get(Number(category.id)) || 0))
            .sort((a, b) => a.sortOrder - b.sortOrder || Number(a.id) - Number(b.id));
        return NextResponse.json(rows);
    } catch (err) {
        console.error('[categories/GET] failed', err instanceof Error ? err.message : 'unknown error');
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}

/** POST /api/categories — create; code/slug are generated (and made unique) server-side. */
export async function POST(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;
        const organizationId = await ensureDefaultOrganization();
        const { data: body, response: invalid } = await readJsonBody(request);
        if (invalid) return invalid;
        const { fields, error } = readFields(body, { partial: false });
        if (error) return error;
        const parentProblem = await parentError(organizationId, fields.parentId);
        if (parentProblem) return parentProblem;
        if (fields.code && await prisma.category.findFirst({ where: { organization_id: organizationId, code: fields.code }, select: { id: true } })) {
            return bad('CATEGORY_CODE_EXISTS', 'รหัสหมวดหมู่นี้ถูกใช้แล้ว', 'code', 409);
        }
        const code = fields.code || await uniqueCode(organizationId, slugify(fields.name).toUpperCase().slice(0, 44));
        const slug = await uniqueSlug(organizationId, body.slug ? slugify(body.slug) : slugify(fields.name));
        const maxOrder = await prisma.$queryRaw`SELECT COALESCE(MAX(sort_order), 0) AS m FROM categories WHERE organization_id = ${organizationId}`;
        const created = await prisma.$transaction(async (tx) => {
            const row = await tx.category.create({
                data: { organization_id: organizationId, name: fields.name, code, slug, isActive: fields.isActive, parentId: fields.parentId ?? null },
                select: { id: true },
            });
            await setCategoryDetail(tx, { organizationId, categoryId: row.id, detail: fields.description || '' });
            await setCategorySortOrder(tx, { organizationId, categoryId: row.id, sortOrder: fields.sortOrder ?? Number(maxOrder?.[0]?.m || 0) + 1 });
            return row;
        });
        await writeAdminAudit({ organizationId, actorUserId: session.uid, action: 'CREATE', entity: 'CATEGORY', entityId: Number(created.id), message: 'Created category' }).catch(() => null);
        return respondCategory(organizationId, Number(created.id), 201);
    } catch (err) {
        if (err?.code === 'P2002') return bad('CATEGORY_EXISTS', 'มีหมวดหมู่นี้อยู่แล้ว', 'name', 409);
        console.error('[categories/POST] failed', err instanceof Error ? err.message : 'unknown error');
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}

/** PUT /api/categories?id= — partial update: omitted fields are left as they are. */
export async function PUT(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;
        const organizationId = await ensureDefaultOrganization();
        const { searchParams } = new URL(request.url);
        const { data: body, response: invalid } = await readJsonBody(request);
        if (invalid) return invalid;
        const id = Number(searchParams.get('id') || body.id);
        if (!Number.isSafeInteger(id) || id <= 0) return bad('INVALID_ID', 'ต้องระบุรหัสหมวดหมู่', 'id');
        const existing = await prisma.category.findFirst({ where: { id, organization_id: organizationId }, select: { id: true } });
        if (!existing) return bad('CATEGORY_NOT_FOUND', 'ไม่พบหมวดหมู่', 'id', 404);
        const { fields, error } = readFields(body, { partial: true });
        if (error) return error;
        const parentProblem = await parentError(organizationId, fields.parentId, id);
        if (parentProblem) return parentProblem;
        if (fields.code && await prisma.category.findFirst({ where: { organization_id: organizationId, code: fields.code, id: { not: id } }, select: { id: true } })) {
            return bad('CATEGORY_CODE_EXISTS', 'รหัสหมวดหมู่นี้ถูกใช้แล้ว', 'code', 409);
        }
        const data = {};
        for (const key of ['name', 'code', 'isActive', 'parentId']) if (fields[key] !== undefined) data[key] = fields[key];
        if (body.slug !== undefined) data.slug = await uniqueSlug(organizationId, slugify(body.slug), id);
        await prisma.$transaction(async (tx) => {
            if (Object.keys(data).length) await tx.category.update({ where: { id_organization_id: { id, organization_id: organizationId } }, data });
            if (fields.description !== undefined) await setCategoryDetail(tx, { organizationId, categoryId: id, detail: fields.description });
            if (fields.sortOrder !== undefined) await setCategorySortOrder(tx, { organizationId, categoryId: id, sortOrder: fields.sortOrder });
        });
        await writeAdminAudit({ organizationId, actorUserId: session.uid, action: 'UPDATE', entity: 'CATEGORY', entityId: id, message: 'Updated category' }).catch(() => null);
        return respondCategory(organizationId, id);
    } catch (err) {
        if (err?.code === 'P2002') return bad('CATEGORY_EXISTS', 'มีหมวดหมู่นี้อยู่แล้ว', 'name', 409);
        console.error('[categories/PUT] failed', err instanceof Error ? err.message : 'unknown error');
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}

/** DELETE /api/categories?id= — refused while courses or sub-categories use it. */
export async function DELETE(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true });
        if (response) return response;
        const organizationId = await ensureDefaultOrganization();
        const id = Number(new URL(request.url).searchParams.get('id'));
        if (!Number.isSafeInteger(id) || id <= 0) return bad('INVALID_ID', 'ต้องระบุรหัสหมวดหมู่', 'id');
        const existing = await prisma.category.findFirst({ where: { id, organization_id: organizationId }, select: { id: true } });
        if (!existing) return bad('CATEGORY_NOT_FOUND', 'ไม่พบหมวดหมู่', 'id', 404);
        const [courses, children] = await Promise.all([
            prisma.course.count({ where: { categoryId: id, organization_id: organizationId } }),
            prisma.category.count({ where: { parentId: id, organization_id: organizationId } }),
        ]);
        if (courses > 0) return bad('CATEGORY_IN_USE', `มีหลักสูตรใช้หมวดหมู่นี้อยู่ ${courses} หลักสูตร`, 'id', 409);
        if (children > 0) return bad('CATEGORY_HAS_CHILDREN', 'หมวดหมู่นี้ยังมีหมวดหมู่ย่อย', 'id', 409);
        await prisma.category.delete({ where: { id_organization_id: { id, organization_id: organizationId } } });
        await writeAdminAudit({ organizationId, actorUserId: session.uid, action: 'DELETE', entity: 'CATEGORY', entityId: id, message: 'Deleted category' }).catch(() => null);
        return NextResponse.json({ success: true });
    } catch (err) {
        if (err?.code === 'P2003') return bad('CATEGORY_IN_USE', 'หมวดหมู่นี้ยังถูกใช้งานอยู่', 'id', 409);
        if (err?.code === 'P2025') return bad('CATEGORY_NOT_FOUND', 'ไม่พบหมวดหมู่', 'id', 404);
        console.error('[categories/DELETE] failed', err instanceof Error ? err.message : 'unknown error');
        return codedError(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง กรุณาลองใหม่อีกครั้ง');
    }
}
