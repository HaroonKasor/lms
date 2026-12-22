'use client';

import { Suspense, useEffect, useRef } from 'react';
import { usePathname, useRouter, useSearchParams } from 'next/navigation';
import LearnerShell from '@/components/shells/LearnerShell';
import PublicShell from '@/components/shells/PublicShell';
import SessionExpiredHost from '@/components/auth/SessionExpiredHost';
import { useToast } from '@/components/ui';

// The footer "ตั้งค่าคุกกี้" button opens the existing consent banner until the
// new cookie settings UI lands (phase 1f), same as the catalogue.
const openCookieSettings = () => window.dispatchEvent(new Event('open-cookie-settings'));

/**
 * `?toast=` values other pages send here → message. The player sends them
 * when it redirects: not enrolled (the media API's own Thai text) and
 * outside the media course's window (the API answers that one in English,
 * so it is translated here, ui-design-rules §7).
 */
export const TOAST_PARAMS = {
    'not-enrolled': 'ต้องลงทะเบียนหลักสูตรนี้ก่อน',
    'not-available': 'หลักสูตรนี้ยังไม่เปิดให้เรียนในช่วงเวลานี้',
};

/**
 * Shows the `?toast=` message once on arrival, then drops the param from the
 * URL (replace, no scroll) so a reload or a shared link does not repeat it.
 * Unknown values are ignored: the URL never becomes page copy.
 */
export function ToastParam() {
    const params = useSearchParams();
    const pathname = usePathname();
    const router = useRouter();
    const toast = useToast();
    const shown = useRef(false);
    const value = params.get('toast');

    useEffect(() => {
        if (!value || shown.current) return;
        shown.current = true;
        const message = Object.hasOwn(TOAST_PARAMS, value) ? TOAST_PARAMS[value] : null;
        if (message) toast.info(message);
        const rest = new URLSearchParams(params.toString());
        rest.delete('toast');
        const query = rest.toString();
        router.replace(`${pathname}${query ? `?${query}` : ''}`, { scroll: false });
    }, [value, params, pathname, router, toast]);

    return null;
}

/**
 * Signed-in visitors get the learner header, everyone else the public one.
 * `user` comes from the server session; it changes the header only, never
 * what the page may show.
 */
export default function DetailShell({ user, children }) {
    const toastParam = (
        <Suspense fallback={null}>
            <ToastParam />
        </Suspense>
    );
    if (user) {
        return (
            <LearnerShell user={user} activeHref="/courses">
                {children}
                {toastParam}
                {/* B7.7 for signed-in learners here until it is mounted app-wide. */}
                <SessionExpiredHost />
            </LearnerShell>
        );
    }
    return (
        <PublicShell activeHref="/courses" onCookieSettings={openCookieSettings}>
            {children}
            {toastParam}
        </PublicShell>
    );
}
