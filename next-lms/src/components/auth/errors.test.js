/**
 * @jest-environment node
 */
import { registerFailure, resetFailure } from './errors';

const coded = (code, message) => ({ status: 400, data: { error: { code, field: 'password', message } }, error: { code, message } });

describe('INVALID_PASSWORD shows the backend rule', () => {
    it('register: the backend message names the exact rule', () => {
        expect(registerFailure(coded('INVALID_PASSWORD', 'รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข')))
            .toEqual({ field: 'password', message: 'รหัสผ่านต้องมีทั้งตัวอักษรและตัวเลข' });
    });

    it('register: falls back to the length rule when the backend sends no text', () => {
        expect(registerFailure(coded('INVALID_PASSWORD', ''))).toEqual({ field: 'password', message: 'รหัสผ่านต้องยาว 8–72 ตัวอักษร' });
    });

    it('reset: the same rule text', () => {
        expect(resetFailure(coded('INVALID_PASSWORD', 'รหัสผ่านต้องไม่มีช่องว่าง'))).toEqual({ field: 'password', message: 'รหัสผ่านต้องไม่มีช่องว่าง' });
    });
});
