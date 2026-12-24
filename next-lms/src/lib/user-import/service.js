import crypto from 'node:crypto';
import prisma from '@/lib/prisma';
import { hashPassword } from '@/lib/password';
import {
    ensureDefaultOrganization,
    ensureOrgUser,
    ensureUserRole,
} from '@/lib/server/enterprise-context';
import { listGroupsFromDb } from '@/lib/server/group-directory-db';
import { setUserGroups } from '@/lib/server/user-group-membership-db';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { createPasswordResetToken } from '@/lib/server/password-reset';
import { configuredAppOrigin } from '@/lib/server/qr-enroll';
import { hasMailConfig, sendPasswordResetEmail } from '@/lib/server/mailer';
import { ENTERPRISE_ROLE_CODES, defaultGroupCodeFromEnterpriseRoleCode } from '@/lib/shared/role-directory';
import { claimImport, createImport, getImport, markImported } from './store';
import { decodeCsvFile, isFormulaCell, parseCsvText, toCsv } from './csv';

export const MAX_FILE_BYTES = 2 * 1024 * 1024;
export const MAX_DATA_ROWS = 2000;
export const IMPORT_ROLES = ['learner', 'instructor', 'admin'];

const REQUIRED_HEADERS = ['username', 'full_name', 'email'];
const ROLE_ALIASES = new Map([
    ['learner', 'learner'], ['ผู้เรียน', 'learner'],
    ['instructor', 'instructor'], ['ผู้สอน', 'instructor'],
    ['admin', 'admin'], ['administrator', 'admin'], ['ผู้ดูแล', 'admin'],
]);
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const USERNAME_RE = /^[A-Za-z0-9._-]{3,50}$/;

export class ImportError extends Error {
    constructor(status, code, message, details = {}) {
        super(message);
        this.status = status;
        this.code = code;
        this.details = details;
    }
}

function normalizeHeader(value) {
    return String(value ?? '').trim().toLowerCase();
}

function splitName(fullName) {
    const parts = String(fullName || '').trim().split(/\s+/).filter(Boolean);
    return { firstName: parts.shift() || '', lastName: parts.join(' ') || null };
}

function publicRow(row) {
    return {
        line: row.line,
        username: row.username,
        fullName: row.fullName,
        email: row.email,
        role: row.role,
        group: row.group,
        status: row.status,
        messages: row.messages,
    };
}

function message(code, text) {
    return { code, message: text };
}

function normalizeRole(value) {
    const normalized = String(value ?? '').trim().toLowerCase();
    if (!normalized) return 'learner';
    return ROLE_ALIASES.get(normalized) || null;
}

function rowFor(values, columns, line) {
    const get = (name) => {
        const index = columns.get(name);
        return index === undefined ? '' : String(values[index] ?? '').trim();
    };
    const username = get('username');
    const fullName = get('full_name');
    const email = get('email').toLowerCase();
    const roleInput = get('role');
    const group = get('group');
    const warnings = [];
    for (const value of values) {
        if (isFormulaCell(value)) warnings.push(message('FORMULA_INJECTION', 'ค่าที่ขึ้นต้นด้วยอักขระสูตรจะถูกทำให้ปลอดภัย'));
    }
    const row = {
        line, username, fullName, email, role: normalizeRole(roleInput) || roleInput || 'learner',
        group, groupCode: '', status: warnings.length ? 'WARNING' : 'READY',
        messages: warnings,
    };
    if (!USERNAME_RE.test(username)) row.messages.push(message('INVALID_USERNAME', 'ชื่อผู้ใช้ต้องมี 3-50 ตัวอักษร และใช้ได้เฉพาะ A-Z, a-z, 0-9, จุด ขีดล่าง หรือขีดกลาง'));
    if (fullName.length < 1 || fullName.length > 200) row.messages.push(message('INVALID_FULL_NAME', 'ชื่อต้องมี 1-200 ตัวอักษร'));
    if (email.length > 254 || !EMAIL_RE.test(email)) row.messages.push(message('INVALID_EMAIL', 'อีเมลไม่ถูกต้อง'));
    if (!normalizeRole(roleInput) && roleInput) row.messages.push(message('INVALID_ROLE', 'บทบาทไม่ถูกต้อง'));
    return row;
}

async function validateDatabase(rows) {
    const names = rows.map((row) => row.username).filter(Boolean);
    const emails = rows.map((row) => row.email).filter(Boolean);
    const existing = await prisma.user.findMany({
        where: { OR: [{ username: { in: names } }, { email: { in: emails } }] },
        select: { username: true, email: true, deletedAt: true, status: true },
    });
    const byUsername = new Map();
    const byEmail = new Map();
    for (const user of existing) {
        byUsername.set(String(user.username).toLowerCase(), user);
        byEmail.set(String(user.email).toLowerCase(), user);
    }
    const seenNames = new Set();
    const seenEmails = new Set();
    for (const row of rows) {
        const nameKey = row.username.toLowerCase();
        const emailKey = row.email.toLowerCase();
        if (seenNames.has(nameKey)) row.messages.push(message('DUPLICATE_USERNAME_IN_FILE', 'ชื่อผู้ใช้ซ้ำในไฟล์'));
        if (seenEmails.has(emailKey)) row.messages.push(message('DUPLICATE_EMAIL_IN_FILE', 'อีเมลซ้ำในไฟล์'));
        seenNames.add(nameKey);
        seenEmails.add(emailKey);
        const existingName = byUsername.get(nameKey);
        const existingEmail = byEmail.get(emailKey);
        if (existingName) {
            row.messages.push(message(
                existingName.deletedAt || existingName.status === 'closed'
                    ? 'EXISTING_TRASHED_USER' : 'DUPLICATE_USERNAME',
                existingName.deletedAt || existingName.status === 'closed'
                    ? 'ชื่อผู้ใช้/อีเมลนี้มีอยู่แล้ว (อยู่ในถังขยะ)' : 'ชื่อผู้ใช้ซ้ำในระบบ'
            ));
        }
        if (existingEmail && existingEmail !== existingName) {
            row.messages.push(message(
                existingEmail.deletedAt || existingEmail.status === 'closed'
                    ? 'EXISTING_TRASHED_USER' : 'DUPLICATE_EMAIL',
                existingEmail.deletedAt || existingEmail.status === 'closed'
                    ? 'ชื่อผู้ใช้/อีเมลนี้มีอยู่แล้ว (อยู่ในถังขยะ)' : 'อีเมลซ้ำในระบบ'
            ));
        }
    }
}

async function validateGroups(rows) {
    const { groups } = await listGroupsFromDb();
    const byName = new Map(groups.map((group) => [String(group.name).trim().toLowerCase(), group]));
    for (const row of rows) {
        if (!row.group) continue;
        const group = byName.get(row.group.toLowerCase());
        if (!group || group.isActive === false) {
            row.messages.push(message('UNKNOWN_GROUP', 'ไม่พบกลุ่ม'));
        } else {
            row.groupCode = group.code;
        }
    }
}

function finalizeRows(rows) {
    for (const row of rows) {
        const hasError = row.messages.some((item) => item.code !== 'FORMULA_INJECTION');
        row.status = hasError ? 'ERROR' : row.messages.length ? 'WARNING' : 'READY';
    }
}

export async function previewImport(file, adminId) {
    const fileName = String(file?.name || '').trim();
    const extension = fileName.toLowerCase().endsWith('.csv');
    const type = String(file?.type || '').toLowerCase();
    if (!extension || (type && type !== 'text/csv' && type !== 'application/csv')) {
        throw new ImportError(400, 'INVALID_FILE', 'กรุณาเลือกไฟล์ CSV');
    }
    if (!file || Number(file.size) > MAX_FILE_BYTES) {
        throw new ImportError(413, 'FILE_TOO_LARGE', 'ไฟล์มีขนาดใหญ่เกิน 2 MB');
    }
    let decoded;
    try {
        decoded = await decodeCsvFile(file);
    } catch (error) {
        if (error.code === 'INVALID_ENCODING') throw new ImportError(400, error.code, error.message);
        throw new ImportError(400, error.code || 'INVALID_FILE', error.message);
    }
    const parsed = parseCsvText(decoded.text);
    if (parsed.length < 1) throw new ImportError(400, 'MISSING_COLUMNS', 'ไม่พบหัวตาราง');
    const headers = parsed[0].values.map(normalizeHeader);
    const columns = new Map();
    headers.forEach((header, index) => {
        if (header && !columns.has(header)) columns.set(header, index);
    });
    const missing = REQUIRED_HEADERS.filter((header) => !columns.has(header));
    if (missing.length) throw new ImportError(400, 'MISSING_COLUMNS', `ไม่พบคอลัมน์ที่จำเป็น: ${missing.join(', ')}`, { missing });
    const unknown = headers.filter((header) => header && !['username', 'full_name', 'email', 'role', 'group'].includes(header));
    const rows = parsed.slice(1).map((item) => rowFor(item.values, columns, item.line));
    if (rows.length > MAX_DATA_ROWS) throw new ImportError(400, 'TOO_MANY_ROWS', 'ไฟล์มีข้อมูลเกิน 2,000 แถว');
    // Unknown headers are a file-level warning; rows stay READY (spec; QA round 2 F19).
    const fileWarnings = unknown.length ? [message('UNKNOWN_COLUMN', `ไม่รู้จักคอลัมน์ (จะไม่นำเข้า): ${unknown.join(', ')}`)] : [];
    await validateGroups(rows);
    await validateDatabase(rows);
    finalizeRows(rows);
    const totals = {
        rows: rows.length,
        valid: rows.filter((row) => row.status !== 'ERROR').length,
        errors: rows.filter((row) => row.status === 'ERROR').length,
        warnings: rows.filter((row) => row.status === 'WARNING').length,
    };
    const importId = createImport({ adminId, fileName, rows, totals });
    return {
        importId, fileName, totals, warnings: fileWarnings, rows: rows.map(publicRow),
    };
}

export function getErrorCsv(importId, adminId) {
    const item = getImport(importId, adminId);
    if (!item) throw new ImportError(404, 'IMPORT_NOT_FOUND', 'ไม่พบรายการนำเข้าหรือหมดอายุแล้ว');
    const rows = item.rows.filter((row) => row.status === 'ERROR');
    return toCsv([
        ['username', 'full_name', 'email', 'role', 'group', 'reason'],
        ...rows.map((row) => [
            row.username, row.fullName, row.email, row.role, row.group,
            row.messages.map((entry) => entry.message).join('; '),
        ]),
    ]);
}

export function templateCsv() {
    return toCsv([
        ['username', 'full_name', 'email', 'role', 'group'],
        ['somchai01', 'สมชาย ใจดี', 'somchai@example.com', 'ผู้เรียน', 'Learner'],
        ['suda.instructor', 'สุดา เก่งงาน', 'suda@example.com', 'ผู้สอน', 'Instructor'],
    ]);
}

function invitationAppOrigin() {
    try {
        const configured = new URL(String(process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || '').trim());
        if (!['http:', 'https:'].includes(configured.protocol) || configured.username || configured.password) return '';
        return configuredAppOrigin();
    } catch {
        return '';
    }
}

async function createOne(row, organizationId, actor) {
    const passwordHash = await hashPassword(crypto.randomBytes(32).toString('base64url'));
    const { firstName, lastName } = splitName(row.fullName || row.username);
    return prisma.$transaction(async (tx) => {
        const duplicate = await tx.user.findFirst({
            where: { OR: [{ username: row.username }, { email: row.email }] },
            select: { id: true },
        });
        if (duplicate) {
            const error = new Error('Duplicate user');
            error.code = 'DUPLICATE';
            throw error;
        }
        const created = await tx.user.create({
            data: {
                username: row.username,
                email: row.email,
                passwordHash,
                emailVerified: true,
                status: 'active',
                profile: { create: { firstName, lastName } },
            },
            select: { id: true, username: true, email: true },
        });
        await ensureOrgUser(tx, { organizationId, userId: created.id });
        await ensureUserRole(tx, { organizationId, userId: created.id, roleCode: row.role.toUpperCase() });
        await setUserGroups(tx, {
            organizationId,
            userId: created.id,
            groups: [row.groupCode || defaultGroupCodeFromEnterpriseRoleCode(row.role.toUpperCase())],
            actor,
        });
        return created;
    });
}

export async function confirmImport(importId, adminId, _request, sendInvitations = true, actor = null) {
    const item = getImport(importId, adminId);
    if (!item) throw new ImportError(404, 'IMPORT_NOT_FOUND', 'ไม่พบรายการนำเข้าหรือหมดอายุแล้ว');
    const candidates = item.rows.filter((row) => row.status !== 'ERROR');
    const mailEnabled = sendInvitations && candidates.length > 0 && hasMailConfig();
    const invitationOrigin = mailEnabled ? invitationAppOrigin() : null;
    if (!item.claimed && !item.imported && mailEnabled && !invitationOrigin) {
        throw new ImportError(503, 'INTERNAL_ERROR', 'ไม่สามารถส่งคำเชิญได้ เนื่องจากยังไม่ได้ตั้งค่า URL ของระบบ');
    }
    if (!claimImport(item)) throw new ImportError(409, 'ALREADY_IMPORTED', 'รายการนี้ถูกนำเข้าแล้ว', { summary: item.imported || null });
    const organizationId = await ensureDefaultOrganization();
    const skipped = [];
    let imported = 0;
    let invitationsSent = 0;
    let invitationsFailed = 0;

    for (let start = 0; start < candidates.length; start += 100) {
        const batch = candidates.slice(start, start + 100);
        for (const row of batch) {
            try {
                const user = await createOne(row, organizationId, actor);
                imported += 1;
                if (sendInvitations) {
                    if (!mailEnabled) {
                        invitationsFailed += 1;
                    } else {
                        try {
                            const { token } = await createPasswordResetToken({ userId: user.id, ttlMinutes: 30 });
                            await sendPasswordResetEmail({
                                to: user.email,
                                name: row.fullName || row.username,
                                resetUrl: `${invitationOrigin}/reset-password?token=${encodeURIComponent(token)}`,
                                ttlMinutes: 30,
                            });
                            invitationsSent += 1;
                        } catch {
                            invitationsFailed += 1;
                        }
                    }
                }
            } catch (error) {
                skipped.push({
                    line: row.line,
                    username: row.username,
                    reason: error?.code === 'DUPLICATE' ? 'ชื่อผู้ใช้/อีเมลนี้มีอยู่แล้ว' : 'ไม่สามารถสร้างผู้ใช้ได้',
                });
            }
        }
    }
    const summary = { imported, skipped, invitationsSent, invitationsFailed };
    markImported(item, summary);
    await writeAdminAudit({
        organizationId,
        actorUserId: adminId,
        action: 'IMPORT',
        entity: 'USER',
        entityId: null,
        message: 'Imported users from CSV',
        details: { importId, fileName: item.fileName, imported, skipped: skipped.length, invitationsSent, invitationsFailed },
        request: { path: `/api/admin/users/import/${importId}/confirm`, method: 'POST' },
    });
    return summary;
}
