'use client';

import { useRef, useState } from 'react';
import { apiFetch } from '@/lib/client/apiFetch';
import { beginChatSession, clearUser, saveUser, setRememberMePreference } from '@/lib/auth';
import { emailRequestFailure, loginFailure } from './errors';

const quiet401 = () => undefined;

/** Role → landing page when there is no `next`. */
export function defaultLanding(role) {
    const value = String(role || '').toLowerCase();
    return value === 'admin' || value === 'instructor' ? '/admin-dashboard' : '/dashboard';
}

/**
 * One sign-in request at a time. On success the old pages' cache is
 * replaced (never a token or password: the session is the HttpOnly cookie).
 */
export function useLogin() {
    const [pending, setPending] = useState(false);
    const lock = useRef(false);

    const login = async ({ identifier, password, remember = false }) => {
        if (lock.current) return { ok: false, skipped: true };
        lock.current = true;
        setPending(true);
        try {
            const result = await apiFetch('/api/auth/login', {
                method: 'POST',
                body: { username: String(identifier || '').trim(), password, rememberMe: Boolean(remember) },
                onUnauthorized: quiet401,
            });
            if (result.ok && result.data?.success && result.data.user) {
                clearUser();
                saveUser(result.data.user, { remember });
                setRememberMePreference(remember);
                beginChatSession({ remember });
                return { ok: true, user: result.data.user };
            }
            return { ok: false, ...loginFailure(result) };
        } finally {
            lock.current = false;
            setPending(false);
        }
    };

    return { login, pending };
}

/** POST an email to forgot-password or resend-verification, once at a time. */
export function useEmailRequest(path) {
    const [pending, setPending] = useState(false);
    const lock = useRef(false);

    const send = async (email) => {
        if (lock.current) return { ok: false, skipped: true };
        lock.current = true;
        setPending(true);
        try {
            const result = await apiFetch(path, { method: 'POST', body: { email: String(email || '').trim().toLowerCase() }, onUnauthorized: quiet401 });
            if (result.ok) return { ok: true };
            return { ok: false, ...emailRequestFailure(result) };
        } finally {
            lock.current = false;
            setPending(false);
        }
    };

    return { send, pending };
}
