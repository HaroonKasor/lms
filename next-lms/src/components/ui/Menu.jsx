'use client';

import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { ChevronDown, EllipsisVertical } from 'lucide-react';
import Button from './Button';
import { cx } from './cx';
import { Portal } from './overlay';
import { t } from './strings';

/**
 * Dropdown / row menu. Figma: Admin v2/Menu (527:19603) — radius 12,
 * padding 6, Shadow/MD; Admin v2/MenuItem (541:19897) — 36 high, radius 12,
 * icon 16, danger items in red after a divider, disabled items show a reason.
 *
 * Keyboard (WAI-ARIA menu button): Enter / Space / ↓ open on the first item,
 * ↑ opens on the last; ↑ ↓ Home End move; letters jump; Enter / Space run;
 * Esc closes and returns focus to the button; Tab closes.
 *
 * Trigger: an icon-only kebab named by `label` (row menus), a text button
 * when `buttonLabel` is given (e.g. "ส่งออก ▾"), or any content in a plain
 * button via `triggerContent` + `triggerClassName` (e.g. avatar + name).
 *
 * Optional (additive):
 * - `variant="outline"`: the round outlined kebab (Learner/IconButton outline,
 *   B2.2) — 40px circle, border/input; 44px on phones.
 * - `header`: non-interactive content above the items (e.g. the account
 *   menu's avatar · name · email, Figma Learner/AccountMenu 221:5275).
 * - `width`: menu width in px (default 220).
 *
 * items: [
 *   { label, icon?, onSelect, tone?: 'danger', disabled?, reason? },
 *   { type: 'separator' },
 * ]
 */
const MENU_WIDTH = 220;
const EDGE = 8;

const OUTLINE_TRIGGER = cx(
    'relative inline-flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-pill border border-line-input bg-surface text-ink-icon max-sm:size-11',
    'transition-colors duration-150 ease-out motion-reduce:transition-none',
    'outline-none ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:outline-offset-2 ui-focus-visible:outline-focus',
    'ui-hover:bg-hover ui-hover:text-ink',
);

export default function Menu({ label = t.moreActions, items = [], buttonLabel, buttonVariant = 'secondary', icon, align = 'end', size = 'sm', triggerContent, triggerClassName, variant, header, width = MENU_WIDTH }) {
    const [open, setOpen] = useState(false);
    const [focusIndex, setFocusIndex] = useState(0);
    const triggerRef = useRef(null);
    const menuRef = useRef(null);
    const typeahead = useRef({ text: '', at: 0 });
    const menuId = useId();
    const triggerId = `${menuId}-trigger`;

    const actionable = items
        .map((item, index) => ({ item, index }))
        .filter(({ item }) => item.type !== 'separator');

    const openAt = (which) => {
        if (actionable.length === 0) return;
        setFocusIndex(which === 'last' ? actionable.length - 1 : 0);
        setOpen(true);
    };

    const close = (returnFocus = true) => {
        setOpen(false);
        if (returnFocus) triggerRef.current?.focus();
    };

    // Move real focus to the active item whenever it changes.
    useEffect(() => {
        if (!open) return;
        const el = menuRef.current?.querySelector(`[data-pos="${focusIndex}"]`);
        el?.focus();
    }, [open, focusIndex]);

    // Place the menu next to its button, inside the viewport. It is portalled
    // so a table card's clipping cannot cut it off.
    const place = useCallback(() => {
        const trigger = triggerRef.current;
        const menu = menuRef.current;
        if (!trigger || !menu) return true;
        const r = trigger.getBoundingClientRect();
        if (r.bottom < 0 || r.top > window.innerHeight) return false; // scrolled away
        const height = menu.offsetHeight;
        let top = r.bottom + 4;
        if (top + height > window.innerHeight - EDGE && r.top - height - 4 > EDGE) top = r.top - height - 4;
        let left = align === 'end' ? r.right - menu.offsetWidth : r.left;
        left = Math.min(Math.max(left, EDGE), window.innerWidth - menu.offsetWidth - EDGE);
        menu.style.top = `${top}px`;
        menu.style.left = `${left}px`;
        return true;
    }, [align]);

    useLayoutEffect(() => {
        if (open) place();
    }, [open, place]);

    // Close on an outside pointer; follow the button while the page scrolls or
    // resizes (phones resize when the address bar hides). Closing on scroll
    // would fight smooth scrolling and focus().
    useEffect(() => {
        if (!open) return undefined;
        let frame = 0;
        const onPointerDown = (event) => {
            if (menuRef.current?.contains(event.target) || triggerRef.current?.contains(event.target)) return;
            setOpen(false);
        };
        const onScroll = (event) => {
            if (menuRef.current?.contains(event.target)) return;
            cancelAnimationFrame(frame);
            frame = requestAnimationFrame(() => {
                if (!place()) setOpen(false);
            });
        };
        const onResize = () => onScroll({ target: window });
        document.addEventListener('pointerdown', onPointerDown);
        window.addEventListener('scroll', onScroll, true);
        window.addEventListener('resize', onResize);
        return () => {
            cancelAnimationFrame(frame);
            document.removeEventListener('pointerdown', onPointerDown);
            window.removeEventListener('scroll', onScroll, true);
            window.removeEventListener('resize', onResize);
        };
    }, [open, place]);

    const run = (item) => {
        if (item.disabled) return;
        close(true);
        item.onSelect?.();
    };

    const jump = (char, now) => {
        const state = typeahead.current;
        state.text = now - state.at > 600 ? char : state.text + char;
        state.at = now;
        const n = actionable.length;
        const labelAt = (p) => String(actionable[p].item.label).toLocaleLowerCase('th');
        const find = (query, from) => {
            for (let k = 0; k < n; k += 1) {
                const p = (from + k) % n;
                if (labelAt(p).startsWith(query)) return p;
            }
            return -1;
        };
        const query = state.text.toLocaleLowerCase('th');
        // A growing word stays on the current item if it still matches.
        let hit = state.text.length > 1 ? find(query, focusIndex) : find(query, focusIndex + 1);
        if (hit < 0 && state.text.length > 1) {
            state.text = char;
            hit = find(char.toLocaleLowerCase('th'), focusIndex + 1);
        }
        if (hit >= 0) setFocusIndex(hit);
    };

    const onMenuKeyDown = (event) => {
        const n = actionable.length;
        switch (event.key) {
            case 'ArrowDown':
                event.preventDefault();
                setFocusIndex((i) => (i + 1) % n);
                break;
            case 'ArrowUp':
                event.preventDefault();
                setFocusIndex((i) => (i - 1 + n) % n);
                break;
            case 'Home':
                event.preventDefault();
                setFocusIndex(0);
                break;
            case 'End':
                event.preventDefault();
                setFocusIndex(n - 1);
                break;
            case 'Escape':
                event.preventDefault();
                event.stopPropagation();
                close(true);
                break;
            case 'Tab':
                event.preventDefault();
                close(true);
                break;
            case 'Enter':
            case ' ':
                event.preventDefault();
                run(actionable[focusIndex].item);
                break;
            default:
                if (event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey) jump(event.key, event.timeStamp);
        }
    };

    const onTriggerKeyDown = (event) => {
        if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openAt('first');
        } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            openAt('last');
        }
    };

    const setTrigger = useCallback((node) => {
        triggerRef.current = node;
    }, []);

    const triggerProps = {
        ref: setTrigger,
        id: triggerId,
        'aria-haspopup': 'menu',
        'aria-expanded': open,
        'aria-controls': open ? menuId : undefined,
        onClick: () => (open ? close(false) : openAt('first')),
        onKeyDown: onTriggerKeyDown,
    };

    const posByIndex = new Map(actionable.map(({ index }, p) => [index, p]));
    return (
        <>
            {triggerContent ? (
                <button type="button" aria-label={label} className={triggerClassName} {...triggerProps}>
                    {triggerContent}
                </button>
            ) : variant === 'outline' && !buttonLabel ? (
                <button type="button" aria-label={label} className={OUTLINE_TRIGGER} {...triggerProps}>
                    {(() => {
                        const TriggerIcon = icon || EllipsisVertical;
                        return <TriggerIcon aria-hidden="true" size={18} />;
                    })()}
                </button>
            ) : buttonLabel ? (
                <Button variant={buttonVariant} size={size} leadingIcon={icon} trailingIcon={ChevronDown} {...triggerProps}>
                    {buttonLabel}
                </Button>
            ) : (
                <Button variant="ghost" size={size} icon={icon || EllipsisVertical} aria-label={label} {...triggerProps} />
            )}
            {open ? (
                <Portal>
                    <div
                        ref={menuRef}
                        id={menuId}
                        role="menu"
                        aria-labelledby={triggerId}
                        data-overlay-root=""
                        onKeyDown={onMenuKeyDown}
                        style={{ top: -9999, left: -9999, width }}
                        className="fixed z-[60] flex max-w-screen-inset flex-col gap-0.5 rounded-popover border border-line bg-surface p-1.5 shadow-elev-md animate-pop-in motion-reduce:animate-none"
                    >
                        {header ? (
                            <>
                                <div role="none" className="px-2 pb-3 pt-2">
                                    {header}
                                </div>
                                <div role="separator" className="my-1 h-px bg-line-subtle" />
                            </>
                        ) : null}
                        {items.map((item, index) => {
                            if (item.type === 'separator') {
                                return <div key={`sep-${index}`} role="separator" className="my-1 h-px bg-line-subtle" />;
                            }
                            const myPos = posByIndex.get(index);
                            const Icon = item.icon;
                            const danger = item.tone === 'danger';
                            return (
                                <button
                                    key={item.key || item.label}
                                    type="button"
                                    role="menuitem"
                                    tabIndex={myPos === focusIndex ? 0 : -1}
                                    data-pos={myPos}
                                    aria-disabled={item.disabled || undefined}
                                    onClick={() => run(item)}
                                    onMouseMove={() => myPos !== focusIndex && setFocusIndex(myPos)}
                                    className={cx(
                                        'flex w-full gap-2.5 rounded-control px-3 text-left text-body outline-none',
                                        'transition-colors duration-150 motion-reduce:transition-none',
                                        'focus-visible:bg-hover focus:bg-hover',
                                        item.disabled ? 'cursor-not-allowed items-start py-2' : 'min-h-9 max-sm:min-h-11 cursor-pointer items-center',
                                        item.disabled ? 'text-ink-disabled' : danger ? 'text-danger-ink' : 'text-ink',
                                    )}
                                >
                                    {Icon ? (
                                        <Icon
                                            aria-hidden="true"
                                            size={16}
                                            className={cx(
                                                'shrink-0',
                                                item.disabled ? 'mt-[3px] text-ink-disabled' : danger ? 'text-danger' : 'text-ink-3',
                                            )}
                                        />
                                    ) : null}
                                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                        <span>{item.label}</span>
                                        {item.disabled && item.reason ? (
                                            <span className="text-caption text-ink-2">{item.reason}</span>
                                        ) : null}
                                    </span>
                                </button>
                            );
                        })}
                    </div>
                </Portal>
            ) : null}
        </>
    );
}
