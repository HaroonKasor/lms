/** @jest-environment node */
jest.mock('@/lib/prisma', () => ({ __esModule: true, default: {} }));

import { missingCourseSummaries } from './enrollment-rules';

test('prerequisite failure summaries expose only id and title', () => {
    const summaries = missingCourseSummaries([{
        id: 88n,
        title: 'หลักสูตรที่ต้องเรียนก่อน',
        courseCode: 'PRE-88',
        organization_id: 1n,
        createdById: 99n,
        internalSettings: { secret: true },
    }]);
    expect(summaries).toEqual([{ id: 88, title: 'หลักสูตรที่ต้องเรียนก่อน' }]);
    expect(Object.keys(summaries[0])).toEqual(['id', 'title']);
});
