'use client';

import { useEffect, useRef, useState } from 'react';
import { usePathname, useRouter } from 'next/navigation';
import { Modal, useToast } from '@/components/ui';
import { apiFetch, setUnauthorizedHandler } from '@/lib/client/apiFetch';
import { clearUser, getUser } from '@/lib/auth';
import { SignInForm } from './LoginView';
import { safeNextPath } from './safeNext';
import { s } from './strings';

const AUTH_PATHS = /^\/(login|register|forgot-password|reset-password|verify-email|welcome|auth)(\/|$)/;
// Several hosts may be mounted (the global one plus a page's own); one
// apiFetch hook dispatches to the most recently mounted host.
const openers = [];
let unsubscribe = null;
function registerOpener(open) {
    openers.push(open);
    if (!unsubscribe) unsubscribe = setUnauthorizedHandler((error) => openers[openers.length - 1]?.(error));
    return () => {
        const at = openers.lastIndexOf(open);
        if (at >= 0) openers.splice(at, 1);
        if (!openers.length && unsubscribe) {
            unsubscribe();
            unsubscribe = null;
        }
    };
}

const assignLocation = (url) => window.location.assign(url);

/** Path + query of the current page as a validated `next`. */
function currentNext() {
    try {
        return safeNextPath(`${window.location.pathname}${window.location.search}`) || '';
    } catch {
        return '';
    }
}

/**
 * B7.7 session expired (Figma 460:14933) as an in-place modal. Registers the
 * app-wide apiFetch 401 hook: when a signed-in visitor's request comes back
 * 401, sign in again here without leaving the page. Anonymous visitors
 * (no cached user) and auth pages are ignored. "ใช้บัญชีอื่น" signs out and
 * goes to /login?next=<this page>.
 *
 * Mount inside <ToastProvider> (app/layout.js). Extra mounts are safe.
 */
export default function SessionExpiredHost({ navigate = assignLocation }) {
    const router = useRouter();
    const pathname = usePathname() || '';
    const toast = useToast();
    const [open, setOpen] = useState(false);
    const [knownUser, setKnownUser] = useState(null);
    const pathRef = useRef(pathname);
    useEffect(() => {
        pathRef.current = pathname;
    }, [pathname]);

    useEffect(() => registerOpener(() => {
        if (AUTH_PATHS.test(pathRef.current)) return;
        const cached = getUser();
        if (!cached) return;
        setKnownUser(cached);
        setOpen(true);
    }), []);

    const signedIn = (user) => {
        setOpen(false);
        if (knownUser && Number(user?.id) !== Number(knownUser.id)) {
            // A different account: nothing on this page belongs to it.
            navigate(currentNext() || '/dashboard');
            return;
        }
        toast.success(s.toastRelogged);
        router.refresh();
    };

    const otherAccount = async () => {
        await apiFetch('/api/auth/logout', { method: 'POST', onUnauthorized: () => undefined });
        clearUser();
        const next = currentNext();
        navigate(next ? `/login?next=${encodeURIComponent(next)}` : '/login');
    };

    return (
        <Modal open={open} onClose={() => setOpen(false)} title={s.reloginTitle} size="sm">
            <SignInForm variant="relogin" showTitle={false} initialEmail={knownUser?.email || ''} onSignedIn={signedIn} otherAccount={otherAccount} />
        </Modal>
    );
}
