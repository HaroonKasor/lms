'use client';

import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { CircleCheck, CircleX, Info, X } from 'lucide-react';
import { cx, devWarn } from './cx';
import { Portal } from './overlay';
import { t } from './strings';

/**
 * App-wide toasts, top-centre under the header (globals.css --toast-top /
 * --toast-center). Learner and public pages: Figma Learner/Toast (white card,
 * border, shadow, y 88). Admin: Figma Admin/Toast 260:3961 (dark card,
 * y 76, centred on the content column). Radius 12, icon + one line. Problems and confirmations of finished actions go here,
 * never as helper text in the page (ui-design-rules §6).
 *
 * const toast = useToast();
 * toast.success('เผยแพร่แล้ว');
 * toast.error(apiMessage);                // backend text wins over fallbacks
 * toast.info('ย้ายไปถังขยะแล้ว', { action: { label: 'เลิกทำ', onClick: undo } });
 *
 * The list is a polite live region; timers pause while it is hovered or focused.
 * Independent of react-toastify (old pages keep GlobalToastProvider).
 */

const ToastContext = createContext(null);

const DURATION = { success: 4000, info: 5000, error: 8000 };
const MAX_VISIBLE = 3;

const TONES = {
    success: { Icon: CircleCheck, icon: 'text-success' },
    error: { Icon: CircleX, icon: 'text-danger in-admin:text-danger-line' },
    info: { Icon: Info, icon: 'text-brand in-admin:text-brand-line' },
};

let counter = 0;

export function ToastProvider({ children }) {
    const [toasts, setToasts] = useState([]);
    const [paused, setPaused] = useState(false);

    const dismiss = useCallback((id) => {
        setToasts((list) => list.filter((item) => item.id !== id));
    }, []);

    const show = useCallback((input, options = {}) => {
        const base = typeof input === 'string' ? { message: input } : input || {};
        const tone = TONES[options.tone || base.tone] ? options.tone || base.tone : 'info';
        counter += 1;
        const item = {
            id: `toast-${counter}`,
            tone,
            message: base.message,
            action: options.action || base.action || null,
            duration: options.duration ?? base.duration ?? DURATION[tone],
        };
        setToasts((list) => [...list, item].slice(-MAX_VISIBLE));
        return item.id;
    }, []);

    const api = useMemo(
        () => ({
            show,
            success: (message, options) => show(message, { ...options, tone: 'success' }),
            error: (message, options) => show(message, { ...options, tone: 'error' }),
            info: (message, options) => show(message, { ...options, tone: 'info' }),
            dismiss,
        }),
        [show, dismiss],
    );

    return (
        <ToastContext.Provider value={api}>
            {children}
            <Portal>
                <ol
                    aria-label={t.notifications}
                    role="status"
                    aria-live="polite"
                    data-overlay-root=""
                    onMouseEnter={() => setPaused(true)}
                    onMouseLeave={() => setPaused(false)}
                    onFocus={() => setPaused(true)}
                    onBlur={(event) => {
                        if (!event.currentTarget.contains(event.relatedTarget)) setPaused(false);
                    }}
                    className="pointer-events-none fixed inset-x-4 top-[var(--toast-top,88px)] z-[70] m-0 flex list-none flex-col items-stretch gap-2 p-0 sm:inset-x-auto sm:left-[var(--toast-center,50%)] sm:-translate-x-1/2 sm:items-center"
                >
                    {toasts.map((item) => (
                        <ToastItem key={item.id} item={item} paused={paused} onDismiss={dismiss} />
                    ))}
                </ol>
            </Portal>
        </ToastContext.Provider>
    );
}

function ToastItem({ item, paused, onDismiss }) {
    const remaining = useRef(item.duration);
    const { Icon, icon } = TONES[item.tone];

    useEffect(() => {
        if (paused || !Number.isFinite(item.duration)) return undefined;
        const startedAt = Date.now();
        const timer = setTimeout(() => onDismiss(item.id), Math.max(remaining.current, 0));
        return () => {
            clearTimeout(timer);
            remaining.current -= Date.now() - startedAt;
        };
    }, [paused, item.id, item.duration, onDismiss]);

    return (
        <li
            className={cx(
                'pointer-events-auto flex w-full items-center gap-2.5 rounded-control border border-line bg-surface py-3 pl-4 pr-2 text-ink shadow-elev-md sm:w-auto sm:min-w-70 sm:max-w-toast',
                'in-admin:border-transparent in-admin:bg-inverse in-admin:text-on-inverse',
                'animate-pop-in motion-reduce:animate-none',
            )}
        >
            <Icon aria-hidden="true" size={18} className={cx('shrink-0', icon)} />
            <p className="m-0 min-w-0 flex-1 text-body font-medium">{item.message}</p>
            {item.action ? (
                <button
                    type="button"
                    onClick={() => {
                        item.action.onClick?.();
                        onDismiss(item.id);
                    }}
                    className="shrink-0 cursor-pointer rounded-control-sm px-2 py-1 text-body font-semibold text-brand-strong outline-none transition-colors duration-150 hover:text-ink focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus motion-reduce:transition-none in-admin:text-brand-line in-admin:hover:text-on-inverse in-admin:focus-visible:outline-brand-line"
                >
                    {item.action.label}
                </button>
            ) : null}
            <button
                type="button"
                aria-label={t.closeToast}
                onClick={() => onDismiss(item.id)}
                className="relative inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-control-sm text-ink-3 outline-none transition-colors duration-150 hover:text-ink focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-focus motion-reduce:transition-none in-admin:text-ink-disabled in-admin:hover:text-on-inverse in-admin:focus-visible:outline-brand-line"
            >
                <X aria-hidden="true" size={16} />
            </button>
        </li>
    );
}

const noop = () => undefined;
const fallback = { show: noop, success: noop, error: noop, info: noop, dismiss: noop };

export function useToast() {
    const ctx = useContext(ToastContext);
    if (!ctx) {
        devWarn('useToast() was called outside <ToastProvider>; the toast was dropped.');
        return fallback;
    }
    return ctx;
}

export default ToastProvider;
