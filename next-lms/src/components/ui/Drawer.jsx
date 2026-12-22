'use client';

import { useId, useRef } from 'react';
import { X } from 'lucide-react';
import Button from './Button';
import { cx } from './cx';
import { Portal, useFocusTrap, useScrollLock } from './overlay';
import { t } from './strings';

/**
 * Side panel for details or a short task without leaving the list.
 * Desktop: slides in from the right, left corners radius 20 (v2 notes).
 * Phone (<640px): full screen. Same focus, Esc and scroll rules as Modal.
 */
const WIDTHS = { sm: 'sm:max-w-drawer-sm', md: 'sm:max-w-drawer-md', lg: 'sm:max-w-drawer-lg' };

export default function Drawer({ open, ...props }) {
    if (!open) return null;
    return (
        <Portal>
            <DrawerPanel {...props} />
        </Portal>
    );
}

function DrawerPanel({ onClose, title, size = 'md', children, footer, initialFocusRef, className }) {
    const panelRef = useRef(null);
    const titleId = useId();
    useScrollLock(true);
    useFocusTrap(panelRef, { initialFocusRef });

    const onKeyDown = (event) => {
        if (event.key === 'Escape') {
            event.stopPropagation();
            onClose?.();
        }
    };

    return (
        <div data-overlay-root="" className="fixed inset-0 z-50 flex justify-end">
            <div
                aria-hidden="true"
                className="absolute inset-0 bg-ink/40 animate-overlay-in motion-reduce:animate-none"
                onClick={onClose}
            />
            <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                tabIndex={-1}
                onKeyDown={onKeyDown}
                className={cx(
                    'relative flex h-dvh w-full flex-col bg-surface text-ink shadow-elev-xl outline-none',
                    'sm:rounded-l-card animate-drawer-in motion-reduce:animate-none',
                    WIDTHS[size] || WIDTHS.md,
                    className,
                )}
            >
                <div className="flex shrink-0 items-center gap-3 border-b border-line-subtle py-4 pl-6 pr-4 max-sm:pt-[max(1rem,env(safe-area-inset-top))]">
                    <h2 id={titleId} className="min-w-0 flex-1 text-h4 text-ink">
                        {title}
                    </h2>
                    <Button variant="ghost" size="sm" icon={X} aria-label={t.close} onClick={onClose} />
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
                {footer ? (
                    <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line-subtle bg-subtle px-6 py-4 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))] max-sm:[&>*]:flex-1">
                        {footer}
                    </div>
                ) : null}
            </div>
        </div>
    );
}
