import bcrypt from 'bcryptjs';
import { randomBytes } from 'node:crypto';

const SALT_ROUNDS = 10;
// One dummy hash per module instance, with the same cost as real passwords.
const DUMMY_PASSWORD_HASH = bcrypt.hashSync(randomBytes(32).toString('hex'), SALT_ROUNDS);
const BCRYPT_PREFIX = /^\$2[aby]\$\d{2}\$/;

export function isHashedPassword(value = '') {
    return BCRYPT_PREFIX.test(String(value));
}

export async function hashPassword(plainText) {
    return bcrypt.hash(String(plainText), SALT_ROUNDS);
}

export async function verifyPassword(plainText, storedPassword) {
    const hasHash = isHashedPassword(storedPassword);
    const matches = await bcrypt.compare(String(plainText), hasHash ? String(storedPassword) : DUMMY_PASSWORD_HASH);
    return hasHash && matches;
}
