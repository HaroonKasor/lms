/** @jest-environment node */
// Phase 7: course auto-approve / course settings / section settings are read
// from and written to real columns, no longer to __map__ learning_assets rows.
jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        course: { findUnique: jest.fn(), findMany: jest.fn(async () => []), updateMany: jest.fn() },
        section: { findUnique: jest.fn(), findMany: jest.fn(async () => []), updateMany: jest.fn() },
        learningAsset: { findMany: jest.fn(async () => []), findFirst: jest.fn(), create: jest.fn(), update: jest.fn(), delete: jest.fn(), deleteMany: jest.fn() },
    },
}));
jest.mock('@/generated/prisma-v2/client', () => ({ Prisma: { DbNull: 'DbNull' } }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn(async () => 8) }));
jest.mock('@/lib/server/tincan-package-config', () => ({ hydrateContentWithConfig: jest.fn((x) => x) }));

import prisma from '@/lib/prisma';
import {
    getCourseAutoApprove, getCourseCompatMaps, getCourseSettings, getSectionCompatMaps, getSectionSettings,
    setCourseAutoApprove, setCourseSettings, setSectionSettings,
} from './compat-db';

beforeEach(() => jest.clearAllMocks());

test('getCourseCompatMaps: auto-approve and settings come from the course columns; content/thumbnail still from map rows', async () => {
    prisma.course.findMany.mockResolvedValueOnce([
        { id: 46n, compatAutoApprove: true, compatSettings: { instructor: 'อ.หนึ่ง', lessons: 3 } },
        { id: 47n, compatAutoApprove: null, compatSettings: null },
        { id: 48n, compatAutoApprove: false, compatSettings: [] },
    ]);
    prisma.learningAsset.findMany.mockResolvedValueOnce([{ storagePath: '__map__/course-content/46', metadataJson: { contentId: 'c-1' } }]);
    const maps = await getCourseCompatMaps([46, 47, 48, 'x', 0]);
    expect(maps.autoApproveByCourseId).toEqual({ 46: true, 48: false });
    expect(maps.courseSettingsByCourseId['46']).toMatchObject({ instructor: 'อ.หนึ่ง', lessons: 3 });
    expect(maps.courseSettingsByCourseId).not.toHaveProperty('47');
    expect(maps.courseSettingsByCourseId).not.toHaveProperty('48');
    expect(maps.contentByCourseId).toEqual({ 46: 'c-1' });
    const paths = prisma.learningAsset.findMany.mock.calls[0][0].where.OR.map((x) => x.storagePath);
    expect(paths.every((p) => /course-(content|thumbnail)\//.test(p))).toBe(true);
    expect(prisma.course.findMany).toHaveBeenCalledWith({ where: { id: { in: [46, 47, 48] } }, select: { id: true, compatAutoApprove: true, compatSettings: true } });
});

test('getSectionCompatMaps reads sections.compat_settings only', async () => {
    prisma.section.findMany.mockResolvedValueOnce([{ id: 351n, compatSettings: { autoApprove: true, groups: ['LEARNER'] } }, { id: 352n, compatSettings: null }]);
    const maps = await getSectionCompatMaps([351, 352]);
    expect(Object.keys(maps.sectionSettingsBySectionId)).toEqual(['351']);
    expect(maps.sectionSettingsBySectionId['351']).toMatchObject({ autoApprove: true, groups: ['LEARNER'] });
    expect(prisma.learningAsset.findMany).not.toHaveBeenCalled();
});

test('the single getters read the columns', async () => {
    prisma.course.findUnique.mockResolvedValueOnce({ compatAutoApprove: false });
    expect(await getCourseAutoApprove(46)).toBe(false);
    prisma.course.findUnique.mockResolvedValueOnce({ compatAutoApprove: null });
    expect(await getCourseAutoApprove(46)).toBeNull();
    prisma.course.findUnique.mockResolvedValueOnce(null);
    expect(await getCourseSettings(46)).toBeNull();
    prisma.section.findUnique.mockResolvedValueOnce({ compatSettings: { autoApprove: true } });
    expect(await getSectionSettings(9)).toMatchObject({ autoApprove: true });
    expect(await getCourseAutoApprove('abc')).toBeNull();
});

test('setters write the columns (settings merged as before) and never touch map rows', async () => {
    await setCourseAutoApprove(46, true);
    expect(prisma.course.updateMany).toHaveBeenLastCalledWith({ where: { id: 46 }, data: { compatAutoApprove: true } });
    await setCourseAutoApprove(46, null);
    expect(prisma.course.updateMany).toHaveBeenLastCalledWith({ where: { id: 46 }, data: { compatAutoApprove: null } });
    prisma.course.findUnique.mockResolvedValueOnce({ compatSettings: { instructor: 'เดิม', lessons: 2 } });
    await setCourseSettings(46, { lessons: 5 });
    expect(prisma.course.updateMany.mock.lastCall[0].data.compatSettings).toMatchObject({ instructor: 'เดิม', lessons: 5 });
    await setCourseSettings(46, null);
    expect(prisma.course.updateMany).toHaveBeenLastCalledWith({ where: { id: 46 }, data: { compatSettings: 'DbNull' } });
    prisma.section.findUnique.mockResolvedValueOnce(null);
    await setSectionSettings(9, { autoApprove: true });
    expect(prisma.section.updateMany.mock.lastCall[0].data.compatSettings).toMatchObject({ autoApprove: true });
    for (const op of ['create', 'update', 'delete', 'deleteMany']) expect(prisma.learningAsset[op]).not.toHaveBeenCalled();
});
