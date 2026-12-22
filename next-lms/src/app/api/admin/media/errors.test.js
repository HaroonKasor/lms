/** @jest-environment node */

import { adminMediaError } from './errors';

test('maps Prisma unique errors to coded conflicts', async () => {
    const response = adminMediaError({ code: 'P2002', message: 'raw database detail' });
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({ error: { code: 'CONFLICT', message: 'รายการนี้มีอยู่แล้ว' } });
});

test('maps missing records to coded not found', async () => {
    const response = adminMediaError({ code: 'P2025', message: 'raw database detail' });
    expect(response.status).toBe(404);
    await expect(response.json()).resolves.toEqual({ error: { code: 'NOT_FOUND', message: 'ไม่พบรายการ' } });
});

test('hides unknown database details', async () => {
    const response = adminMediaError({ code: 'P9999', message: 'secret SQL detail' });
    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({ error: { code: 'INTERNAL_ERROR', message: 'เกิดข้อผิดพลาดภายในระบบ' } });
});
