'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { LogOut } from 'lucide-react';
import { ConfirmDialog } from '@/components/ui';
import { common as s } from './strings';

/**
 * Asks before leaving a page with unsaved edits.
 * - Reload / close tab: the browser's own "leave site?" prompt (beforeunload).
 * - Clicking any same-site link (sidebar, breadcrumb, "ยกเลิก"): our confirm
 *   dialog; "ออกโดยไม่บันทึก" then navigates.
 * Optional `title`, `details` (ConfirmDialog rows) and `warning` override the defaults.
 * Programmatic navigation (router.push after a save) is never blocked.
 * Browser Back inside the app is not intercepted (the App Router has no
 * blocking API); see the 4b report.
 */
export default function UnsavedChangesGuard({ when, title, details, warning }) {
    const router = useRouter();
    const [pendingHref, setPendingHref] = useState(null);

    useEffect(() => {
        if (!when) return undefined;
        const onBeforeUnload = (event) => {
            event.preventDefault();
            // Older browsers need a value to show the prompt.
            event.returnValue = '';
        };
        const onClick = (event) => {
            if (event.defaultPrevented || event.button !== 0) return;
            if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
            const anchor = event.target instanceof Element ? event.target.closest('a[href]') : null;
            if (!anchor || anchor.target === '_blank' || anchor.hasAttribute('download')) return;
            let url;
            try {
                url = new URL(anchor.href, window.location.href);
            } catch {
                return;
            }
            if (url.origin !== window.location.origin) return;
            if (url.pathname === window.location.pathname && url.search === window.location.search) return;
            event.preventDefault();
            event.stopPropagation();
            setPendingHref(`${url.pathname}${url.search}${url.hash}`);
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        document.addEventListener('click', onClick, true);
        return () => {
            window.removeEventListener('beforeunload', onBeforeUnload);
            document.removeEventListener('click', onClick, true);
        };
    }, [when]);

    return (
        <ConfirmDialog
            open={Boolean(pendingHref)}
            tone="danger"
            icon={LogOut}
            size={details?.length ? 'md' : undefined}
            title={title || s.unsavedTitle}
            details={details}
            warning={warning || s.unsavedWarning}
            cancelLabel={s.unsavedStay}
            confirmLabel={s.unsavedLeave}
            onCancel={() => setPendingHref(null)}
            onConfirm={() => {
                const href = pendingHref;
                setPendingHref(null);
                if (href) router.push(href);
            }}
        />
    );
}
