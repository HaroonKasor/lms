/** @jest-environment node */
jest.mock('@prisma/adapter-mariadb', () => ({ PrismaMariaDb: jest.fn() }));
jest.mock('@/generated/prisma-v2/client', () => ({
    PrismaClient: jest.fn(() => ({ $extends: jest.fn(() => ({})) })),
}));

const keys = ['DB_HOST', 'DB_PORT', 'DB_USER', 'DB_PASSWORD', 'DB_NAME', 'DB_POOL_SIZE', 'DATABASE_URL'];
const original = Object.fromEntries(keys.map((key) => [key, process.env[key]]));
beforeEach(() => {
    keys.forEach((key) => { delete process.env[key]; });
    delete globalThis.__adapter;
    delete globalThis.__prisma;
    jest.resetModules();
});
afterEach(() => {
    for (const [key, value] of Object.entries(original)) {
        if (value === undefined) delete process.env[key];
        else process.env[key] = value;
    }
    delete globalThis.__adapter;
    delete globalThis.__prisma;
});

test('missing configuration cannot construct a default database adapter', () => {
    const prisma = require('./prisma').default;
    expect(require('@prisma/adapter-mariadb').PrismaMariaDb).not.toHaveBeenCalled();
    expect(() => prisma.user).toThrow('DATABASE_URL');
    expect(require('@prisma/adapter-mariadb').PrismaMariaDb).not.toHaveBeenCalled();
});

test('explicit database configuration requires both credential fields', () => {
    process.env.DB_HOST = 'localhost';
    process.env.DB_USER = 'fixture';
    const prisma = require('./prisma').default;
    expect(() => prisma.user).toThrow('DB_USER and DB_PASSWORD');
});

test('configured database URL supplies credentials to the adapter', () => {
    process.env.DATABASE_URL = 'mysql://fixture:mock-db-password@localhost/fixture';
    const prisma = require('./prisma').default;
    void prisma.user;
    void prisma.user;
    expect(require('@prisma/adapter-mariadb').PrismaMariaDb).toHaveBeenCalledTimes(1);
    expect(require('@prisma/adapter-mariadb').PrismaMariaDb).toHaveBeenCalledWith(expect.objectContaining({
        user: 'fixture', password: 'mock-db-password',
    }));
});


test.each([
    [undefined, 10],
    ['oops', 10],
    ['6.5', 10],
    [' 20 ', 20],
    ['3', 5],
    ['60', 50],
])('configures the Prisma pool with DB_POOL_SIZE=%s (limit %s)', (configured, limit) => {
    if (configured !== undefined) process.env.DB_POOL_SIZE = configured;
    process.env.DATABASE_URL = 'mysql://fixture:mock-db-password@localhost/fixture';
    const prisma = require('./prisma').default;
    void prisma.user;
    expect(require('@prisma/adapter-mariadb').PrismaMariaDb).toHaveBeenCalledWith(expect.objectContaining({
        connectionLimit: limit,
    }));
});

test('explicit DB settings use the same configured pool size', () => {
    process.env.DB_USER = 'fixture';
    process.env.DB_PASSWORD = 'mock-db-password';
    process.env.DB_POOL_SIZE = '20';
    const prisma = require('./prisma').default;
    void prisma.user;
    expect(require('@prisma/adapter-mariadb').PrismaMariaDb).toHaveBeenCalledWith(expect.objectContaining({
        connectionLimit: 20,
    }));
});
