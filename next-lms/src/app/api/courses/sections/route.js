import { NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getSectionCompatMaps, setSectionSettings } from '@/lib/server/compat-db';
import { requireSession } from '@/lib/server/auth';
import { readJsonBody } from '@/lib/server/request-validation';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { writeAdminAudit } from '@/lib/server/admin-audit';
import { codedError, parsePositiveInt } from '@/lib/server/api-errors';
import { isRetryableTransactionError } from '@/lib/server/db-retry';
import { bookError, bookJsonError } from '@/lib/books/errors';
import { ownedBook } from '@/lib/books/admin';
import { backfillPackageSection, ownedPackage } from '@/lib/lesson-packages/service';
import { managedCourseDenial as denyUnlessManaged } from '@/lib/course-authoring/route-utils';

const SECTION_SELECT = {
    id: true, courseId: true, assetId: true, title: true, orderNo: true,
    sectionType: true, isActive: true, isPublic: true, isPreview: true,
    maxLearner: true, lessonPackageId: true, bookId: true,
};

function associationRequested(body) {
    return body.lessonPackageId !== undefined || body.bookId !== undefined;
}

async function sectionAssociations(body, courseId, sectionType, session, db) {
    const data = {};
    for (const field of ['lessonPackageId', 'bookId']) {
        if (body[field] === undefined) continue;
        if (body[field] === null) {
            data[field] = null;
            continue;
        }
        const value = body[field];
        if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0) {
            throw bookError('INVALID_ID', 'รหัสต้องเป็นจำนวนเต็มบวก', 400, { field });
        }
        data[field] = value;
    }
    if (data.lessonPackageId) {
        const pkg = await ownedPackage(data.lessonPackageId, session, db);
        if (Number(pkg.courseId) !== Number(courseId)) throw bookError('INVALID_COURSE', 'บทเรียนนี้ไม่ได้อยู่ในหลักสูตรนี้', 400, { field: 'lessonPackageId' });
        if (pkg.status !== 'published') throw bookError('PACKAGE_NOT_PUBLISHED', 'ต้องเผยแพร่บทเรียนก่อนผูกกับหลักสูตร', 409);
        if (sectionType === 'quiz') throw bookError('INVALID_SECTION', 'ไม่สามารถผูกบทเรียนกับส่วนแบบทดสอบได้', 400, { field: 'sectionType' });
    }
    if (data.bookId) {
        const book = await ownedBook(data.bookId, session, db);
        if (book.status !== 'published' || book.visibility === 'hidden' || !book.pdfPath || book.pageCount <= 0) {
            throw bookError('BOOK_NOT_PUBLISHED', 'ต้องเผยแพร่หนังสือที่มีไฟล์ PDF และเปิดให้อ่านก่อนผูกกับหลักสูตร', 409);
        }
        if (sectionType === 'quiz') throw bookError('INVALID_SECTION', 'ไม่สามารถผูกหนังสือกับส่วนแบบทดสอบได้', 400, { field: 'sectionType' });
    }
    return data;
}

function sectionError(error, notFoundCode = 'SECTION_NOT_FOUND') {
    if (error?.code === 'P2003') return codedError(404, 'NOT_FOUND', 'ไม่พบหลักสูตรหรือข้อมูลที่ต้องการผูก');
    if (error?.code === 'P2025') return codedError(404, notFoundCode, 'ไม่พบบทเรียน');
    if (error?.code === 'P2002' || error?.code === 'P2034') return codedError(409, 'SECTION_BUSY', 'มีการแก้ไขบทเรียนพร้อมกัน กรุณาลองใหม่');
    return bookJsonError(error);
}

function legacyId(value) {
    if (typeof value !== 'number' && typeof value !== 'string') return undefined;
    return parsePositiveInt(value).value;
}

function sectionTitle(body) {
    const value = body.name || body.title;
    if (typeof value !== 'string' || !value.trim() || value.trim().length > 255) {
        throw bookError('INVALID_TITLE', 'กรุณาระบุชื่อบทเรียนที่มีความยาวไม่เกิน 255 ตัวอักษร', 400, { field: 'name' });
    }
    return value.trim();
}

function bodyError(response) {
    if (response.status === 413) return response;
    if (response.status === 415) return codedError(415, 'INVALID_CONTENT_TYPE', 'ต้องส่งข้อมูลรูปแบบ JSON');
    return codedError(400, 'INVALID_JSON', 'รูปแบบข้อมูลที่ส่งมาไม่ถูกต้อง');
}

function isTruthyFlag(value) {
    if (value === true) return true;
    if (typeof value === 'number') return value > 0;
    if (typeof value === 'string') {
        const normalized = value.trim().toLowerCase();
        if (!normalized) return false;
        return ['1', 'true', 'yes', 'y', 'on'].includes(normalized);
    }
    return false;
}

function normalizeSectionType(value) {
    const raw = String(value || '').trim().toLowerCase();
    if (!raw) return 'lesson';
    if (raw === 'video' || raw === 'scorm' || raw === 'tincan' || raw === 'lesson') return 'lesson';
    if (raw === 'quiz') return 'quiz';
    if (raw === 'assignment') return 'assignment';
    if (raw === 'live') return 'live';
    if (raw === 'resource') return 'resource';
    if (raw === 'other') return 'other';
    return 'lesson';
}

function normalizeSection(section, sectionSettingsBySectionId = {}) {
    const sectionKey = String(section?.id || '');
    const settings = sectionSettingsBySectionId?.[sectionKey] || {};
    const groups = Array.isArray(settings?.groups) ? settings.groups : [];
    return {
        ...section,
        sessionCode: String(settings?.sessionCode || '').trim(),
        name: section.title || '',
        detail: String(settings?.detail || '').trim(),
        registerDateFrom: String(settings?.registerDateFrom || '').trim(),
        registerDateTo: String(settings?.registerDateTo || '').trim(),
        registerUnlimit: Boolean(settings?.registerUnlimit),
        learnDateTo: String(settings?.learnDateTo || '').trim(),
        learnDateUnlimit: settings?.learnDateUnlimit !== false,
        maxLearner: section.maxLearner || 0,
        maxLearnerUnlimit: section.maxLearner == null || Boolean(settings?.maxLearnerUnlimit),
        status: section.isActive ? 'active' : 'inactive',
        autoApprove: settings?.autoApprove ?? true,
        certificate: Boolean(settings?.certificate),
        autoCert: Boolean(settings?.autoCert),
        cohortModule: Boolean(settings?.cohortModule),
        groups: groups.join(','),
    };
}

/**
 * GET - Get sections for a specific course
 */
export async function GET(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true, allowInstructor: true });
        if (response) return response;

        const { searchParams } = new URL(request.url);
        const rawCourseId = searchParams.get('courseId') || searchParams.get('lrscourseid');
        const courseId = legacyId(rawCourseId);

        if (!courseId) {
            return codedError(400, 'INVALID_ID', 'รหัสหลักสูตรต้องเป็นจำนวนเต็มบวก', 'courseId');
        }
        const denied = await denyUnlessManaged(courseId, await ensureDefaultOrganization(), session);
        if (denied) return denied;

        const sections = await prisma.section.findMany({
            where: { courseId },
            orderBy: [{ orderNo: 'asc' }, { id: 'asc' }],
            select: SECTION_SELECT,
        });

        const sectionCompatMaps = await getSectionCompatMaps(sections.map((section) => section?.id));
        return NextResponse.json(
            sections.map((section) => normalizeSection(section, sectionCompatMaps?.sectionSettingsBySectionId || {}))
        );
    } catch (err) {
        return sectionError(err);
    }
}

/**
 * POST - Create a new section for a course
 */
export async function POST(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true, allowInstructor: true });
        if (response) return response;
        const organizationId = await ensureDefaultOrganization();

        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) return bodyError(invalidBodyResponse);
        const courseId = legacyId(body.courseId);

        if (!courseId) {
            return codedError(400, 'INVALID_ID', 'รหัสหลักสูตรต้องเป็นจำนวนเต็มบวก', 'courseId');
        }

        const deniedCourse = await denyUnlessManaged(courseId, organizationId, session);
        if (deniedCourse) return deniedCourse;

        const title = sectionTitle(body);

        const sectionType = normalizeSectionType(body.sectionType);
        const createSection = async (db) => {
            const associations = await sectionAssociations(body, courseId, sectionType, session, db);
            const maxOrder = await db.section.aggregate({
                where: { courseId },
                _max: { orderNo: true },
            });
            return db.section.create({
                data: {
                    courseId,
                    title,
                    orderNo: (maxOrder?._max?.orderNo || 0) + 1,
                    sectionType,
                    maxLearner: isTruthyFlag(body.maxLearnerUnlimit) ? null : (Number(body.maxLearner) || null),
                    isActive: String(body.status || 'active').toLowerCase() !== 'inactive',
                    isPublic: body.isPublic ?? false,
                    ...associations,
                },
                select: SECTION_SELECT,
            });
        };
        const section = associationRequested(body)
            ? await prisma.$transaction(createSection, { isolationLevel: 'Serializable' })
            : await createSection(prisma);

        await setSectionSettings(section.id, {
            registerDateFrom: body.registerDateFrom,
            registerDateTo: body.registerDateTo,
            registerUnlimit: body.registerUnlimit,
            learnDateTo: body.learnDateTo,
            learnDateUnlimit: body.learnDateUnlimit,
            maxLearnerUnlimit: body.maxLearnerUnlimit,
            sessionCode: body.sessionCode,
            detail: body.detail,
            autoApprove: body.autoApprove,
            certificate: body.certificate,
            autoCert: body.autoCert,
            cohortModule: body.cohortModule,
            groups: body.groups,
        });

        const sectionCompatMaps = await getSectionCompatMaps([section.id]);
        await writeAdminAudit({
            organizationId,
            actorUserId: session.uid,
            actorUsername: session.user?.username || '',
            actorEmail: session.user?.email || '',
            action: 'CREATE',
            entity: 'SECTION',
            entityId: section?.id ?? null,
            message: 'Created section',
            severity: 'info',
            details: {
                courseId,
                title: section?.title || '',
                sectionType: section?.sectionType || '',
                lessonPackageId: section.lessonPackageId == null ? null : Number(section.lessonPackageId),
                bookId: section.bookId == null ? null : Number(section.bookId),
            },
            request: { path: '/api/courses/sections', method: 'POST' },
        });
        const backfill = section.isActive && section.lessonPackageId
            ? await backfillPackageSection({ sectionId: section.id, courseId: section.courseId, packageId: section.lessonPackageId })
            : null;
        return NextResponse.json({
            success: true,
            section: normalizeSection(section, sectionCompatMaps?.sectionSettingsBySectionId || {}),
            ...(backfill ? { packageCompletionBackfill: backfill } : {}),
        });
    } catch (err) {
        return sectionError(err, 'COURSE_NOT_FOUND');
    }
}

/**
 * PUT - Update an existing section
 */
export async function PUT(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true, allowInstructor: true });
        if (response) return response;
        const organizationId = await ensureDefaultOrganization();

        const { data: body, response: invalidBodyResponse } = await readJsonBody(request);
        if (invalidBodyResponse) return bodyError(invalidBodyResponse);

        const id = legacyId(body.id);
        if (!id) {
            return codedError(400, 'INVALID_ID', 'รหัสบทเรียนต้องเป็นจำนวนเต็มบวก', 'id');
        }

        const existingSection = await prisma.section.findUnique({
            where: { id },
            select: {
                id: true,
                courseId: true,
                title: true,
                sectionType: true,
                maxLearner: true,
                isActive: true,
                isPublic: true,
                lessonPackageId: true,
                bookId: true,
            },
        });
        if (!existingSection) {
            return codedError(404, 'SECTION_NOT_FOUND', 'ไม่พบบทเรียน');
        }
        // The section's own course decides (a body courseId is ignored).
        const deniedSection = await denyUnlessManaged(existingSection.courseId, organizationId, session);
        if (deniedSection) return deniedSection;

        // A bounded backfill can resume only on an explicit rebind of the
        // same package, so a cursor cannot skip learners on a new binding.
        const backfillAfterId = legacyId(body.packageCompletionBackfillAfter);
        if (body.packageCompletionBackfillAfter !== undefined &&
            (!backfillAfterId || body.lessonPackageId !== Number(existingSection.lessonPackageId))) {
            return codedError(400, 'INVALID_ID', 'รหัสเริ่มต้นสำหรับผูกบทเรียนซ้ำไม่ถูกต้อง', 'packageCompletionBackfillAfter');
        }

        const title = sectionTitle(body);

        const hasStatus = body.status !== undefined && body.status !== null && body.status !== '';
        const hasIsPublic = typeof body.isPublic === 'boolean';
        const hasMaxLearnerUnlimit = body.maxLearnerUnlimit !== undefined && body.maxLearnerUnlimit !== null && body.maxLearnerUnlimit !== '';
        const hasMaxLearner = body.maxLearner !== undefined && body.maxLearner !== null && body.maxLearner !== '';

        let nextMaxLearner = existingSection.maxLearner;
        if (hasMaxLearnerUnlimit && isTruthyFlag(body.maxLearnerUnlimit)) {
            nextMaxLearner = null;
        } else if (hasMaxLearnerUnlimit || hasMaxLearner) {
            nextMaxLearner = Number(body.maxLearner) || null;
        }

        const updateSection = async (db) => {
            // Read the current binding and its progress in the same serializable
            // transaction as the update, including when two editors race.
            const current = associationRequested(body)
                ? await db.section.findUnique({ where: { id }, select: SECTION_SELECT })
                : existingSection;
            if (!current) throw bookError('SECTION_NOT_FOUND', 'ไม่พบบทเรียน', 404);
            if (backfillAfterId && body.lessonPackageId !== Number(current.lessonPackageId)) {
                throw bookError('INVALID_ID', 'รหัสเริ่มต้นสำหรับผูกบทเรียนซ้ำไม่ถูกต้อง', 400, { field: 'packageCompletionBackfillAfter' });
            }
            const sectionType = normalizeSectionType(body.sectionType || current.sectionType);
            const associations = await sectionAssociations(body, existingSection.courseId, sectionType, session, db);
            const changesBinding = Object.entries(associations).some(([key, value]) =>
                String(value) !== String(current[key] ?? null));
            if (changesBinding && await db.learningProgress.count({ where: { sectionId: id } })) {
                throw bookError('SECTION_REBIND_HAS_PROGRESS', 'ไม่สามารถเปลี่ยนเนื้อหาของบทเรียนที่มีความคืบหน้าการเรียนแล้ว', 409);
            }
            if (sectionType === 'quiz' && current.sectionType !== 'quiz' &&
                ((associations.lessonPackageId === undefined ? current.lessonPackageId : associations.lessonPackageId) ||
                 (associations.bookId === undefined ? current.bookId : associations.bookId))) {
                throw bookError('INVALID_SECTION', 'ไม่สามารถเปลี่ยนส่วนที่ผูกบทเรียนหรือหนังสือเป็นแบบทดสอบได้', 400, { field: 'sectionType' });
            }
            return db.section.update({
                where: { id },
                data: {
                    title,
                    sectionType,
                    maxLearner: nextMaxLearner,
                    isActive: hasStatus
                        ? String(body.status).toLowerCase() !== 'inactive'
                        : existingSection.isActive,
                    isPublic: hasIsPublic ? body.isPublic : existingSection.isPublic,
                    ...associations,
                },
                select: SECTION_SELECT,
            });
        };
        const section = associationRequested(body)
            ? await prisma.$transaction(async (tx) => {
                // Take the same exclusive section lock as learner progress before any reads.
                await tx.$queryRaw`SELECT id FROM sections WHERE id = ${id} FOR UPDATE`;
                return updateSection(tx);
            }, { isolationLevel: 'Serializable' }).catch((error) => {
                if (isRetryableTransactionError(error)) {
                    throw bookError('SECTION_BUSY', 'มีการแก้ไขบทเรียนพร้อมกัน กรุณาลองใหม่', 409);
                }
                throw error;
            })
            : await updateSection(prisma);

        if (
            body.registerDateFrom !== undefined
            || body.registerDateTo !== undefined
            || body.registerUnlimit !== undefined
            || body.learnDateTo !== undefined
            || body.learnDateUnlimit !== undefined
            || body.maxLearnerUnlimit !== undefined
            || body.sessionCode !== undefined
            || body.detail !== undefined
            || body.autoApprove !== undefined
            || body.certificate !== undefined
            || body.autoCert !== undefined
            || body.cohortModule !== undefined
            || body.groups !== undefined
        ) {
            await setSectionSettings(section.id, {
                registerDateFrom: body.registerDateFrom,
                registerDateTo: body.registerDateTo,
                registerUnlimit: body.registerUnlimit,
                learnDateTo: body.learnDateTo,
                learnDateUnlimit: body.learnDateUnlimit,
                maxLearnerUnlimit: body.maxLearnerUnlimit,
                sessionCode: body.sessionCode,
                detail: body.detail,
                autoApprove: body.autoApprove,
                certificate: body.certificate,
                autoCert: body.autoCert,
                cohortModule: body.cohortModule,
                groups: body.groups,
            });
        }

        const sectionCompatMaps = await getSectionCompatMaps([section.id]);
        await writeAdminAudit({
            organizationId,
            actorUserId: session.uid,
            actorUsername: session.user?.username || '',
            actorEmail: session.user?.email || '',
            action: 'UPDATE',
            entity: 'SECTION',
            entityId: section?.id ?? id,
            message: 'Updated section',
            severity: 'info',
            details: {
                title: section?.title || '',
                sectionType: section?.sectionType || '',
                isActive: Boolean(section?.isActive),
                isPublic: Boolean(section?.isPublic),
                lessonPackageId: section.lessonPackageId == null ? null : Number(section.lessonPackageId),
                bookId: section.bookId == null ? null : Number(section.bookId),
                previousLessonPackageId: existingSection.lessonPackageId == null ? null : Number(existingSection.lessonPackageId),
                previousBookId: existingSection.bookId == null ? null : Number(existingSection.bookId),
            },
            request: { path: '/api/courses/sections', method: 'PUT' },
        });
        const backfill = section.isActive && section.lessonPackageId && (body.lessonPackageId != null || !existingSection.isActive)
            ? await backfillPackageSection({ sectionId: section.id, courseId: section.courseId, packageId: section.lessonPackageId, afterId: backfillAfterId })
            : null;
        return NextResponse.json({
            success: true,
            section: normalizeSection(section, sectionCompatMaps?.sectionSettingsBySectionId || {}),
            ...(backfill ? { packageCompletionBackfill: backfill } : {}),
        });
    } catch (err) {
        return sectionError(err);
    }
}

/**
 * DELETE - Delete a section
 */
export async function DELETE(request) {
    try {
        const { session, response } = await requireSession(request, { requireAdmin: true, allowInstructor: true });
        if (response) return response;
        const organizationId = await ensureDefaultOrganization();

        const { searchParams } = new URL(request.url);
        const id = legacyId(searchParams.get('id'));
        if (!id) return codedError(400, 'INVALID_ID', 'รหัสบทเรียนต้องเป็นจำนวนเต็มบวก', 'id');

        const section = await prisma.section.findUnique({ where: { id }, select: { courseId: true } });
        if (!section) return codedError(404, 'SECTION_NOT_FOUND', 'ไม่พบบทเรียน');
        const denied = await denyUnlessManaged(section.courseId, organizationId, session);
        if (denied) return denied;

        const progressCount = await prisma.learningProgress.count({ where: { sectionId: id } });
        if (progressCount > 0) {
            return codedError(400, 'SECTION_HAS_PROGRESS', 'ไม่สามารถลบบทเรียนที่มีความคืบหน้าการเรียนแล้ว');
        }

        const deletingSection = await prisma.section.findUnique({
            where: { id },
            select: { id: true, courseId: true, title: true, sectionType: true },
        });
        await prisma.section.delete({ where: { id } });
        await setSectionSettings(id, null);
        await writeAdminAudit({
            organizationId,
            actorUserId: session.uid,
            actorUsername: session.user?.username || '',
            actorEmail: session.user?.email || '',
            action: 'DELETE',
            entity: 'SECTION',
            entityId: id,
            message: 'Deleted section',
            severity: 'warning',
            details: {
                courseId: deletingSection?.courseId ?? null,
                title: deletingSection?.title || '',
                sectionType: deletingSection?.sectionType || '',
            },
            request: { path: '/api/courses/sections', method: 'DELETE' },
        });
        return NextResponse.json({ success: true });
    } catch (err) {
        return sectionError(err);
    }
}
