'use client';

import { useId, useRef } from 'react';
import { X } from 'lucide-react';
import Button from './Button';
import { cx } from './cx';
import { Portal, useFocusTrap, useScrollLock } from './overlay';
import { t } from './strings';

/**
 * Accessible dialog. Desktop: centred card (radius 20, Shadow/XL).
 * Phone (<640px): bottom sheet. Figma: Admin/DialogHeader (138:288),
 * Admin/DialogFooter (138:289); radius from the v2 notes (dialog 12 → 20).
 *
 * - Focus moves in, Tab is trapped, Esc closes, focus goes back to the opener.
 * - Page scroll is locked while open.
 * - Use only for short decisions; forms with 4+ fields belong on a full page.
 */
const SIZES = { sm: 'sm:max-w-dialog-sm', md: 'sm:max-w-dialog-md', lg: 'sm:max-w-dialog-lg' };

export default function Modal({ open, ...props }) {
    if (!open) return null;
    return (
        <Portal>
            <ModalPanel {...props} />
        </Portal>
    );
}

function ModalPanel({
    onClose,
    title,
    icon: Icon,
    tone = 'default',
    size = 'md',
    children,
    footer,
    initialFocusRef,
    dismissible = true,
    describedBy,
    className,
}) {
    const panelRef = useRef(null);
    const titleId = useId();
    useScrollLock(true);
    useFocusTrap(panelRef, { initialFocusRef });

    const onKeyDown = (event) => {
        if (event.key === 'Escape' && dismissible) {
            event.stopPropagation();
            onClose?.();
        }
    };

    return (
        <div data-overlay-root="" className="fixed inset-0 z-50 flex items-end justify-center sm:items-center sm:p-6">
            <div
                aria-hidden="true"
                className="absolute inset-0 bg-ink/40 animate-overlay-in motion-reduce:animate-none"
                onClick={() => dismissible && onClose?.()}
            />
            <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={titleId}
                aria-describedby={describedBy}
                tabIndex={-1}
                onKeyDown={onKeyDown}
                className={cx(
                    'relative flex w-full flex-col overflow-hidden bg-surface text-ink shadow-elev-xl outline-none',
                    'max-h-[90dvh] rounded-t-card sm:max-h-[min(85dvh,880px)] sm:rounded-card',
                    'animate-sheet-in sm:animate-dialog-in motion-reduce:animate-none',
                    SIZES[size] || SIZES.md,
                    className,
                )}
            >
                <div className="flex shrink-0 items-center gap-3 pb-4 pl-6 pr-4 pt-5">
                    {Icon ? (
                        <span
                            aria-hidden="true"
                            className={cx(
                                'inline-flex size-9 shrink-0 items-center justify-center rounded-pill',
                                tone === 'danger' ? 'bg-danger-soft text-danger' : 'bg-brand-soft text-brand',
                            )}
                        >
                            <Icon size={18} />
                        </span>
                    ) : null}
                    <h2 id={titleId} className="min-w-0 flex-1 text-h4 text-ink">
                        {title}
                    </h2>
                    {dismissible ? (
                        <Button variant="ghost" size="sm" icon={X} aria-label={t.close} onClick={onClose} />
                    ) : null}
                </div>
                <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-5">{children}</div>
                {footer ? (
                    <div className="flex shrink-0 items-center justify-end gap-2 border-t border-line-subtle bg-subtle px-6 py-4 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))] max-sm:[&>*]:flex-1">
                        {footer}
                    </div>
                ) : null}
            </div>
        </div>
    );
}
