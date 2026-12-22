import prisma from '@/lib/prisma';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';

// Category detail now lives on categories.description (4b item 5; migrated and
// backfilled from the old __map__/category-detail learning_assets rows by
// 20261114060000_admin_round_category_fields). Raw SQL keeps this working on a
// Prisma client generated before the column existed.

function normalizeDetail(value) {
    return String(value || '').trim();
}

export async function getCategoryDetailMapByIds(categoryIds = [], organizationIdInput = null) {
    const ids = Array.from(new Set((categoryIds || []).map(Number).filter((value) => Number.isInteger(value) && value > 0)));
    if (ids.length === 0) return new Map();
    const organizationId = organizationIdInput || await ensureDefaultOrganization();
    const rows = await prisma.$queryRaw`SELECT id, description, sort_order AS sortOrder FROM categories WHERE organization_id = ${organizationId} AND FIND_IN_SET(id, ${ids.join(',')})`;
    const map = new Map(rows.map((row) => [Number(row.id), normalizeDetail(row.description)]));
    for (const id of ids) if (!map.has(id)) map.set(id, '');
    return map;
}

/** { id → sortOrder } for the given categories. */
export async function getCategorySortOrderMap(categoryIds = [], organizationId) {
    const ids = Array.from(new Set((categoryIds || []).map(Number).filter((value) => Number.isInteger(value) && value > 0)));
    if (ids.length === 0) return new Map();
    const rows = await prisma.$queryRaw`SELECT id, sort_order AS sortOrder FROM categories WHERE organization_id = ${organizationId} AND FIND_IN_SET(id, ${ids.join(',')})`;
    return new Map(rows.map((row) => [Number(row.id), Number(row.sortOrder) || 0]));
}

export async function setCategoryDetail(tx, { organizationId, categoryId, detail = '' }) {
    const id = Number(categoryId || 0);
    if (!Number.isInteger(id) || id <= 0) return;
    const value = normalizeDetail(detail) || null;
    await tx.$executeRaw`UPDATE categories SET description = ${value} WHERE id = ${id} AND organization_id = ${organizationId}`;
}

export async function setCategorySortOrder(tx, { organizationId, categoryId, sortOrder }) {
    await tx.$executeRaw`UPDATE categories SET sort_order = ${Number(sortOrder)} WHERE id = ${Number(categoryId)} AND organization_id = ${organizationId}`;
}

/** Kept for callers of the old API: the detail is deleted with the category row. */
export async function deleteCategoryDetail() {}
