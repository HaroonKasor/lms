import { NextResponse } from 'next/server';

export function codedError(status, code, message, field, headers = {}) {
    const error = { code, message };
    if (field) error.field = field;
    return NextResponse.json({ error }, { status, headers });
}

export function parsePositiveInt(value, { fallback, min = 1, max, field = 'page' } = {}) {
    if (value === null || value === undefined || value === '') return { value: fallback };
    if (!/^\d+$/.test(String(value))) return { error: field };
    const parsed = Number(value);
    if (!Number.isSafeInteger(parsed) || parsed < min || (max && parsed > max)) return { error: field };
    return { value: parsed };
}
