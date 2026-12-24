/** @jest-environment node */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { load } from 'js-yaml';

const repo = path.resolve(__dirname, '../..');
const read = (file) => fs.readFileSync(path.join(repo, file), 'utf8');
const production = load(read('docker-compose.prod.yml'));
const development = load(read('docker-compose.yml'));

test('production has one public app proxy and no phpMyAdmin service', () => {
    expect(production.services.phpmyadmin).toBeUndefined();
    expect(production.services.caddy.depends_on).toEqual(['web']);
    expect(production.services.caddy.ports).toEqual(['80:80', '443:443']);
    expect(production.services.web.ports).toBeUndefined();
    expect(production.services.db.ports).toBeUndefined();

    const caddy = read('deploy/Caddyfile');
    expect(caddy).not.toMatch(/phpmyadmin|index\.php|redir|handle_path/i);
    expect(caddy.match(/^\s*reverse_proxy[^\r\n]+/gm)?.map(line => line.trim()))
        .toEqual(['reverse_proxy web:3000 {']);

    // Only Cloudflare's ranges are trusted, and the client IP comes from CF-Connecting-IP.
    const trusted = caddy.match(/^\s*trusted_proxies static ([^\r\n]+)/m)?.[1].trim().split(/\s+/);
    expect(trusted?.length).toBeGreaterThan(10);
    expect(trusted).toEqual(expect.arrayContaining(['173.245.48.0/20', '2400:cb00::/32']));
    expect(trusted.every(range => /^[0-9a-f:.]+\/\d{1,3}$/i.test(range))).toBe(true);
    expect(trusted).not.toContain('0.0.0.0/0');
    expect(caddy).toMatch(/^\s*client_ip_headers CF-Connecting-IP\s*$/m);
    const block = caddy.match(/reverse_proxy web:3000 \{\r?\n([\s\S]*?)\r?\n\s*\}\r?\n/)?.[1] ?? '';
    expect(block.trim()).toBe('header_up X-Forwarded-For {client_ip}');
});

test('development phpMyAdmin is restricted to loopback', () => {
    expect(development.services.phpmyadmin.ports)
        .toEqual(['127.0.0.1:${PHPMYADMIN_PORT:-8083}:80']);
});

test('production keeps every runtime storage root mounted outside the image layer', () => {
    expect(production.services.web.volumes).toEqual(expect.arrayContaining([
        './next-lms/data:/app/data',
        './next-lms/public/content:/app/public/content',
        './next-lms/public/uploads/courses:/app/public/uploads/courses',
        './next-lms/private:/app/private',
        './next-lms/storage:/app/storage',
    ]));
    const dockerfile = read('next-lms/Dockerfile');
    expect(dockerfile).toMatch(/^USER node\s*$/m);
    expect(dockerfile).toContain('ENTRYPOINT ["sh", "/usr/local/bin/lms-entrypoint"]');
});

test.each([['production', production], ['development', development]])('%s compose passes raw app credentials to the entrypoint', (_name, config) => {
    const { db, web } = config.services;
    expect(web.environment.DATABASE_URL).toBeUndefined();
    expect(web.environment.DB_USER).toBe(db.environment.MYSQL_USER);
    expect(web.environment.DB_PASSWORD).toBe(db.environment.MYSQL_PASSWORD);
    expect(web.environment.DB_NAME).toBe(db.environment.MYSQL_DATABASE);
    expect(web.environment.DB_HOST).toBe('db');
});

const entrypoint = read('next-lms/docker/entrypoint.sh').replace(/\r\n/g, '\n');
const shellEnv = Object.fromEntries(Object.entries(process.env).filter(([key]) =>
    /^(PATH|SYSTEMROOT|WINDIR|COMSPEC|PATHEXT|TEMP|TMP)$/i.test(key)
));

// Synthetic characters exercise URL delimiters, shell metacharacters and Unicode.
const codePoints = [64, 58, 47, 63, 35, 37, 36, 32, 39, 34, 96, 92, 10, 0xe01, 33, 40, 41, 42];
const fixture = String.fromCodePoint(...codePoints);
const dbEnv = {
    DB_USER: 'fixture',
    DB_PASSWORD: fixture,
    DB_NAME: 'fixture_db',
    DB_HOST: 'db',
    DB_PORT: '3306',
};

function launch(overrides, child) {
    return spawnSync('sh', ['-s', '--', process.execPath, '-e', child], {
        input: entrypoint,
        encoding: 'utf8',
        env: {
            ...shellEnv,
            // Keep Git for Windows' MSYS shell from rewriting test strings.
            MSYS2_ARG_CONV_EXCL: '*',
            MSYS2_ENV_CONV_EXCL: 'DB_USER;DB_PASSWORD;DB_NAME;DATABASE_URL;EXPECTED_URL',
            ...dbEnv,
            ...overrides,
        },
    });
}

test('entrypoint constructs a URL that round-trips special characters without logging it', () => {
    const result = launch({ DB_USER: fixture, DB_NAME: fixture }, `
        const expected = String.fromCodePoint(...${JSON.stringify(codePoints)});
        const url = new URL(process.env.DATABASE_URL);
        const valid =
            process.env.DB_PASSWORD === expected &&
            decodeURIComponent(url.username) === expected &&
            decodeURIComponent(url.password) === expected &&
            decodeURIComponent(url.pathname.slice(1)) === expected &&
            url.hostname === 'db' && url.port === '3306' &&
            url.search === '' && url.hash === '';
        process.exit(valid ? 0 : 1);
    `);
    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
});

test('entrypoint preserves an explicit release URL and the child exit status', () => {
    const explicit = 'mysql://release:' + encodeURIComponent(fixture) + '@db:3306/fixture_db';
    const result = launch({
        DB_PASSWORD: '',
        DATABASE_URL: explicit,
        EXPECTED_URL: explicit,
    }, "process.exit(process.env.DATABASE_URL === process.env.EXPECTED_URL ? 7 : 1)");
    expect(result.status).toBe(7);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
});

test('entrypoint fails before starting the command when credentials are missing', () => {
    const result = launch({ DB_PASSWORD: '' }, 'process.exit(0)');
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr.trim()).toBe('DB_USER and DB_PASSWORD are required.');
});

test('development Mailpit SMTP and UI are restricted to loopback', () => {
    expect(development.services.mailpit.ports).toEqual([
        '127.0.0.1:${MAILPIT_SMTP_PORT:-1025}:1025',
        '127.0.0.1:${MAILPIT_UI_PORT:-8025}:8025',
    ]);
});

// Non-repeating synthetic fixture (not a real secret): 40 distinct-looking characters.
const validSigningConfig = Array.from({ length: 40 }, (_, i) => String.fromCharCode(65 + ((i * 7) % 26)) + i).join('').slice(0, 40);

test.each([
    ['missing secret', {}, 'SESSION_SECRET'],
    ['short secret', { SESSION_SECRET: validSigningConfig.slice(0, 31) }, 'SESSION_SECRET'],
    ['short secret with padding', { SESSION_SECRET: ' ' + validSigningConfig.slice(0, 30) + ' ' }, 'SESSION_SECRET'],
    ['repeated-character secret', { SESSION_SECRET: 'x'.repeat(32) }, 'SESSION_SECRET'],
    ['placeholder secret', { SESSION_SECRET: 'change-me-' + validSigningConfig }, 'SESSION_SECRET'],
    ['placeholder legacy secret', { NEXTAUTH_SECRET: 'your_session_secret ' + validSigningConfig }, 'SESSION_SECRET'],
    ['blank configured PII salt', { SESSION_SECRET: validSigningConfig, PII_HASH_SALT: '   ' }, 'PII_HASH_SALT'],
])('production startup rejects %s without exposing configuration values', (_label, config, setting) => {
    const result = launch({ NODE_ENV: 'production', ...config }, 'process.exit(7)');
    expect(result.status).toBe(1);
    expect(result.stdout.length).toBe(0);
    expect(result.stderr.includes(setting)).toBe(true);
    for (const value of Object.values(config)) {
        if (value.trim()) expect(result.stderr.includes(value)).toBe(false);
    }
});

test.each([
    ['valid production secret', { NODE_ENV: 'production', SESSION_SECRET: validSigningConfig }],
    ['valid legacy production secret', { NODE_ENV: 'production', NEXTAUTH_SECRET: validSigningConfig }],
    ['development without secrets', { NODE_ENV: 'development' }],
])('%s reaches the startup command', (_label, config) => {
    const result = launch({ TRUSTED_PROXY_HOPS: '1', ...config }, 'process.exit(7)');
    expect(result.status).toBe(7);
    expect(result.stderr.length).toBe(0);
});

test('production without a trusted forwarding source warns on stderr but still starts', () => {
    const result = launch({ NODE_ENV: 'production', SESSION_SECRET: validSigningConfig, TRUSTED_PROXY_HOPS: '0' }, 'process.exit(7)');
    expect(result.status).toBe(7);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('no trusted forwarding source');
    expect(result.stderr.includes(validSigningConfig)).toBe(false);
});

test('trusting CF-Connecting-IP silences the forwarding warning', () => {
    const result = launch({ NODE_ENV: 'production', SESSION_SECRET: validSigningConfig, TRUST_CF_CONNECTING_IP: 'true' }, 'process.exit(7)');
    expect(result.status).toBe(7);
    expect(result.stderr.length).toBe(0);
});
