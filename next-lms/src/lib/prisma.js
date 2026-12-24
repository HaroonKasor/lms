import { PrismaClient } from '@/generated/prisma-v2/client';
import { PrismaMariaDb } from '@prisma/adapter-mariadb';
import { DB_POOL_SIZE } from '@/lib/server/db-retry';

const globalForPrisma = globalThis;

function getMariaDbConfig() {
    const explicitHost = String(process.env.DB_HOST || '').trim();
    const explicitPort = String(process.env.DB_PORT || '').trim();
    const explicitUser = String(process.env.DB_USER || '').trim();
    const explicitPassword = process.env.DB_PASSWORD;
    const explicitDbName = String(process.env.DB_NAME || '').trim();

    // Prefer explicit DB_* envs in containers to avoid URL parsing edge-cases.
    if (explicitHost || explicitUser || explicitPassword !== undefined || explicitDbName) {
        if (!explicitUser || !explicitPassword) throw new Error('DB_USER and DB_PASSWORD are required.');
        return {
            host: explicitHost || '127.0.0.1',
            port: Number(explicitPort || '3306'),
            user: explicitUser,
            password: explicitPassword,
            database: explicitDbName || 'lms_enterprise',
            // Needed for MySQL 8+ auth (caching_sha2_password) when using mariadb connector.
            allowPublicKeyRetrieval: true,
            connectionLimit: DB_POOL_SIZE,
            connectTimeout: 10000,
            acquireTimeout: 30000,
        };
    }

    const databaseUrl = String(process.env.DATABASE_URL || '').trim();
    if (databaseUrl) {
        try {
            const url = new URL(databaseUrl);
            if (!url.username || !url.password) throw new Error();
            return {
                host: url.hostname || '127.0.0.1',
                port: Number(url.port || '3306'),
                user: decodeURIComponent(url.username),
                password: decodeURIComponent(url.password),
                database: url.pathname.replace(/^\//, '') || 'lms_enterprise',
                // Needed for MySQL 8+ auth (caching_sha2_password) when using mariadb connector.
                allowPublicKeyRetrieval: true,
                connectionLimit: DB_POOL_SIZE,
                connectTimeout: 10000,
                acquireTimeout: 30000,
            };
        } catch {
            throw new Error('DATABASE_URL must contain valid database credentials.');
        }
    }

    throw new Error('DATABASE_URL or explicit DB_USER and DB_PASSWORD are required.');
}

function normalizeBigInts(value) {
    if (typeof value === 'bigint') {
        const asNumber = Number(value);
        return Number.isSafeInteger(asNumber) ? asNumber : String(value);
    }
    if (Array.isArray(value)) {
        return value.map((item) => normalizeBigInts(item));
    }
    if (value && typeof value === 'object') {
        if (value instanceof Date) return value;
        const proto = Object.getPrototypeOf(value);
        if (proto !== Object.prototype && proto !== null) {
            return value;
        }
        const next = {};
        for (const [key, item] of Object.entries(value)) {
            next[key] = normalizeBigInts(item);
        }
        return next;
    }
    return value;
}

let client;

// Next.js can load route modules during a build without connecting to the DB.
// Construct the adapter on first use so runtime credentials are never needed in
// the build image and missing credentials cannot lead to a default connection.
function getPrisma() {
    if (client) return client;
    const config = getMariaDbConfig();
    const adapter = globalForPrisma.__adapter ?? new PrismaMariaDb(config);
    const cachedPrisma = globalForPrisma.__prisma;
    const shouldRecreateClient =
        !cachedPrisma ||
        typeof cachedPrisma.user === 'undefined' ||
        typeof cachedPrisma.organizations === 'undefined';

    const prismaBase = shouldRecreateClient ? new PrismaClient({ adapter }) : cachedPrisma;
    client = shouldRecreateClient
        ? prismaBase.$extends({
            query: {
                $allOperations: async ({ args, query }) => {
                    const result = await query(args);
                    return normalizeBigInts(result);
                },
            },
        })
        : prismaBase;

    if (process.env.NODE_ENV !== 'production') {
        globalForPrisma.__adapter = adapter;
        globalForPrisma.__prisma = client;
    }
    return client;
}

const prisma = new Proxy({}, {
    get(_target, key) {
        const current = getPrisma();
        const value = Reflect.get(current, key, current);
        return typeof value === 'function' ? value.bind(current) : value;
    },
});

export default prisma;
