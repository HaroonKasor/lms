#!/bin/sh
set -eu

# Standalone production must have valid signing config before it can serve health.
if [ "${NODE_ENV:-}" = "production" ]; then
    node -e '
        const { SESSION_SECRET, NEXTAUTH_SECRET, PII_HASH_SALT, TRUSTED_PROXY_HOPS, TRUST_CF_CONNECTING_IP } = process.env;
        const secret = (SESSION_SECRET || NEXTAUTH_SECRET || "").trim();
        // Keep this in sync with src/lib/session.js.
        if (secret.length < 32 || /^(.)\1*$/su.test(secret)
            || /^(?:change[-_ ]?(?:me|this)|replace[-_ ]?(?:me|with)|your[-_ ]?(?:(?:session|nextauth)[-_ ]?)?secret|(?:dev|example|default|dummy|test)[-_ ]?(?:session[-_ ]?)?secret|placeholder)(?:$|[-_ ])/i.test(secret)) {
            console.error("SESSION_SECRET (or NEXTAUTH_SECRET) must be at least 32 characters and must not be a placeholder or repeated character in production.");
            process.exit(1);
        }
        if (PII_HASH_SALT && !PII_HASH_SALT.trim()) {
            console.error("PII_HASH_SALT must be non-blank when set.");
            process.exit(1);
        }
        const hops = Number.parseInt((TRUSTED_PROXY_HOPS || "").trim(), 10);
        if (!(hops > 0 && hops <= 10) && (TRUST_CF_CONNECTING_IP || "").trim().toLowerCase() !== "true") {
            console.warn("WARNING: Production has no trusted forwarding source. Check TRUSTED_PROXY_HOPS and TRUST_CF_CONNECTING_IP.");
        }
    '
fi

# An explicitly supplied URL (for example, the release account) takes precedence.
if [ -z "${DATABASE_URL:-}" ]; then
    DATABASE_URL=$(node -e '
        const { DB_USER, DB_PASSWORD, DB_NAME, DB_HOST, DB_PORT } = process.env;
        if (!DB_USER || !DB_PASSWORD) {
            console.error("DB_USER and DB_PASSWORD are required.");
            process.exit(1);
        }
        const user = encodeURIComponent(DB_USER);
        const password = encodeURIComponent(DB_PASSWORD);
        const database = encodeURIComponent(DB_NAME || "lms_enterprise");
        process.stdout.write("mysql://" + user + ":" + password + "@" +
            (DB_HOST || "db") + ":" + (DB_PORT || "3306") + "/" + database);
    ')
    export DATABASE_URL
fi

exec "$@"
