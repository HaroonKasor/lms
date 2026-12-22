'use client';

import { useCallback, useState } from 'react';
import { Info } from 'lucide-react';
import { Button, Modal } from '@/components/ui';
import { p } from './strings';

/** /login?next=<this page>; only same-site paths, so `next` can never leave the site. */
export function loginHref(pathname, search = '') {
    const path = typeof pathname === 'string' && pathname.startsWith('/') && !pathname.startsWith('//') ? pathname : '/admin-dashboard';
    const query = typeof search === 'string' && search.startsWith('?') ? search : '';
    return `/login?${new URLSearchParams({ next: `${path}${query}` })}`;
}

/**
 * I3 · 401 (Figma 349:33455): the session ended while the page was open.
 * Different from 403: the person may use the page, they only need to sign in.
 */
export function SessionExpiredDialog({ open, onClose }) {
    const signIn = () => {
        window.location.assign(loginHref(window.location.pathname, window.location.search));
    };
    return (
        <Modal
            open={open}
            onClose={onClose}
            title={p.expiredTitle}
            size="md"
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>
                        {p.cancel}
                    </Button>
                    <Button onClick={signIn}>{p.expiredLogin}</Button>
                </>
            }
        >
            <div className="flex items-start gap-2.5 rounded-tag border border-brand-line bg-brand-soft p-3 text-body-sm text-ink">
                <Info aria-hidden="true" size={18} className="mt-px shrink-0 text-brand" />
                <p className="m-0 min-w-0">{p.expiredNote}</p>
            </div>
        </Modal>
    );
}

/**
 * `check(result)` is true (and opens the dialog) when an apiFetch result is a
 * 401, so callers can stop and skip their own error toast:
 *   if (session.check(result)) return;
 */
export function useSessionGuard() {
    const [expired, setExpired] = useState(false);
    const check = useCallback((result) => {
        if (result && !result.ok && result.status === 401) {
            setExpired(true);
            return true;
        }
        return false;
    }, []);
    const dialog = <SessionExpiredDialog open={expired} onClose={() => setExpired(false)} />;
    return { expired, check, dialog };
}
