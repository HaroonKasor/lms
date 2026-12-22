import { Prisma } from '@/generated/prisma-v2/client';

/** Prisma rejects a bare null for nullable Json columns; this writes SQL NULL. */
export function dbJson(value) {
    return value === null || value === undefined ? Prisma.DbNull : value;
}
