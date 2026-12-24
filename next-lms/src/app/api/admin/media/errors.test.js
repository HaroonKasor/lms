/** @jest-environment node */

import { adminMediaError } from './errors';

test('maps Prisma unique errors to coded conflicts', async () => {
    const response = adminMediaError({ code: 'P2002', message: 'raw database detail' });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: { code: 'CONFLICT', message: 'รายการนี้มีอยู่แล้ว' } });
});

test('maps foreign key errors to a coded conflict', async () => {
    const response = adminMediaError({ code: 'P2003', message: 'raw database detail' });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: { code: 'CONFLICT', message: 'รายการอ้างอิงไม่ถูกต้องหรือยังมีการใช้งานอยู่' } });
});

test('maps missing records to coded not found', async () => {
    const response = adminMediaError({ code: 'P2025', message: 'raw database detail' });
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: { code: 'NOT_FOUND', message: 'ไม่พบรายการ' } });
});

test.each([
    { code: 'P9999', message: 'raw SQL detail', status: 400 },
    { code: 'PROVIDER_ERROR', message: 'raw provider detail', status: 500, details: { private: 'internal' } },
])('hides unknown database/provider details', async (error) => {
    const response = adminMediaError(error);
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: { code: 'INTERNAL_ERROR', message: 'เกิดข้อผิดพลาดภายในระบบ' } });
});


test('localizes client errors and drops unexpected details', async () => {
    const response = adminMediaError({ code: 'INVALID_ID', status: 400, message: 'raw detail', details: { internal: 'raw detail' } });
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({ error: { code: 'INVALID_ID', message: 'รหัสรายการไม่ถูกต้อง' } });
});

test('preserves structured conflict details used by the UI', async () => {
    const response = adminMediaError({ code: 'MEDIA_IN_USE', status: 409, details: { courses: [{ id: 3, title: 'Course' }], internal: 'raw detail' } });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: { code: 'MEDIA_IN_USE', message: 'สื่อนี้ยังมีการใช้งานในหลักสูตรสื่อ', courses: [{ id: 3, title: 'Course' }] } });
});

test('returns the documented Thai cover image message', async () => {
    const response = adminMediaError(Object.assign(new Error(), { code: 'INVALID_COVER_IMAGE', status: 400 }));
    expect(response.status).toBe(400);
    await expect(response.json()).resolves.toEqual({
        error: { code: 'INVALID_COVER_IMAGE', message: 'รูปปกต้องเป็นไฟล์รูปภาพที่อัปโหลดผ่านระบบเท่านั้น' },
    });
});
