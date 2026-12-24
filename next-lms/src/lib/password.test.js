/** @jest-environment node */
import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';
import { hashPassword, verifyPassword } from './password';

test('missing or invalid stored passwords perform one comparison using a fixed hash at the real cost', async () => {
    const candidate = randomBytes(24).toString('hex');
    const realHash = await hashPassword(candidate);
    const compare = jest.spyOn(bcrypt, 'compare').mockResolvedValue(true);
    try {
        expect(await verifyPassword(candidate, null)).toBe(false);
        expect(await verifyPassword(candidate, '!')).toBe(false);
        expect(await verifyPassword(candidate, realHash)).toBe(true);
        expect(compare).toHaveBeenCalledTimes(3);
        const dummy = compare.mock.calls[0][1];
        expect(bcrypt.getRounds(dummy)).toBe(bcrypt.getRounds(realHash));
        expect(compare.mock.calls[1][1] === dummy).toBe(true);
        expect(compare.mock.calls[2][1] === realHash).toBe(true);
    } finally {
        compare.mockRestore();
    }
});
