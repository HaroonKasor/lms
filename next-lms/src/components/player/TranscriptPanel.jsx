'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import { CaptionsOff, ChevronDown, ChevronUp, LoaderCircle, Lock, Search, X } from 'lucide-react';
import { Button, EmptyState, cx } from '@/components/ui';
import { colorTransition, focusRing, touchTarget } from '@/components/ui/cx';
import { MAX_QUERY, findMatches, normalizeQuery, splitHighlight } from './transcript';
import { formatTime } from './time';
import { s } from './strings';

const PENDING = new Set(['QUEUED', 'PROCESSING']);

function prefersReducedMotion() {
    try {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
        return false;
    }
}

/** The scrolling tab panel, if it really scrolls (it does not when stacked under the video). */
function scroller(node) {
    const panel = node?.closest('[role="tabpanel"]');
    return panel && panel.scrollHeight > panel.clientHeight + 1 ? panel : null;
}

function centre(row, { smooth = true } = {}) {
    const panel = scroller(row);
    if (!panel || !row) return;
    const rowRect = row.getBoundingClientRect();
    const panelRect = panel.getBoundingClientRect();
    const delta = rowRect.top - panelRect.top - (panel.clientHeight / 2 - rowRect.height / 2);
    if (Math.abs(delta) < 4) return;
    panel.scrollBy({ top: delta, behavior: smooth && !prefersReducedMotion() ? 'smooth' : 'auto' });
}

/** B4.3 result arrows: 28px round icon buttons (44px touch area on phones). */
function NavButton({ label, icon: Icon, disabled, onClick }) {
    return (
        <button
            type="button"
            aria-label={label}
            disabled={disabled || undefined}
            onClick={onClick}
            className={cx(
                'relative inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-pill text-ink-icon ui-hover:bg-hover disabled:cursor-not-allowed disabled:opacity-40',
                colorTransition,
                focusRing,
                touchTarget,
            )}
        >
            <Icon aria-hidden="true" size={16} />
        </button>
    );
}

/** Matched text as React text inside <mark> — never HTML. */
function Highlighted({ text, query, segmentIndex, current }) {
    const parts = splitHighlight(text, query);
    return parts.map((part) =>
        part.match ? (
            <mark
                key={part.offset}
                className={cx(
                    'rounded-[4px] px-0.5 font-semibold text-ink',
                    current && current.index === segmentIndex && current.offset === part.offset ? 'bg-warn/50' : 'bg-warn/20',
                )}
            >
                {part.text}
            </mark>
        ) : (
            <span key={part.offset}>{part.text}</span>
        ),
    );
}

/**
 * แท็บข้อความ — Learner/TranscriptLine (155:2249): click a line to seek;
 * the playing line is tinted and followed (auto-scroll pauses as soon as the
 * learner scrolls, with a button to follow again); lines past the furthest
 * watched point are readable but locked. B4.3: search with "1 จาก 2" and ↑ ↓.
 */
export default function TranscriptPanel({ status, segments, activeIndex, lockedFrom, query, onQueryChange, onSeek, onLocked }) {
    const rootRef = useRef(null);
    const rowRefs = useRef(new Map());
    const [following, setFollowing] = useState(true);
    const [cursor, setCursor] = useState(0);
    const q = normalizeQuery(query);
    const matches = useMemo(() => findMatches(segments, q), [segments, q]);
    const current = matches.length ? matches[Math.min(cursor, matches.length - 1)] : null;

    // Learner scrolls the panel → stop following the playhead.
    useEffect(() => {
        const panel = rootRef.current?.closest('[role="tabpanel"]');
        if (!panel) return undefined;
        // Only where the panel scrolls on its own; stacked under the video the page scrolls.
        const stop = () => {
            if (scroller(panel)) setFollowing(false);
        };
        const onKey = (event) => {
            if (['PageUp', 'PageDown', 'Home', 'End', 'ArrowUp', 'ArrowDown'].includes(event.key) && event.target === panel) stop();
        };
        panel.addEventListener('wheel', stop, { passive: true });
        panel.addEventListener('touchmove', stop, { passive: true });
        panel.addEventListener('keydown', onKey);
        return () => {
            panel.removeEventListener('wheel', stop);
            panel.removeEventListener('touchmove', stop);
            panel.removeEventListener('keydown', onKey);
        };
    }, []);

    // Follow the playing line (not while searching).
    useEffect(() => {
        if (!following || q || activeIndex < 0) return;
        centre(rowRefs.current.get(activeIndex));
    }, [activeIndex, following, q]);

    // Show the selected search result.
    useEffect(() => {
        if (current) centre(rowRefs.current.get(current.index));
    }, [current]);

    const step = (by) => {
        if (!matches.length) return;
        setCursor((value) => (Math.min(value, matches.length - 1) + by + matches.length) % matches.length);
    };

    if (PENDING.has(status)) return <EmptyState icon={LoaderCircle} title={s.transcriptPending} />;
    if (!segments.length) return <EmptyState icon={CaptionsOff} title={s.transcriptNone} />;

    return (
        <div ref={rootRef} className="-m-4 flex flex-col">
            <div className="sticky -top-4 z-10 flex flex-col gap-2 border-b border-line bg-surface px-4 pb-2 pt-3">
                <div role="search" className="w-full">
                    <label htmlFor="transcript-search" className="sr-only">{s.transcriptSearch}</label>
                    <div
                        className={cx(
                            'flex h-11 w-full items-center gap-2.5 rounded-pill border border-line-input bg-surface px-4',
                            colorTransition,
                            'focus-within:border-2 focus-within:border-brand focus-within:px-[15px]',
                        )}
                    >
                        <Search aria-hidden="true" size={18} className="shrink-0 text-ink-icon" />
                        <input
                            id="transcript-search"
                            type="search"
                            value={query}
                            maxLength={MAX_QUERY}
                            placeholder={s.transcriptSearch}
                            autoComplete="off"
                            onChange={(event) => {
                                setCursor(0);
                                onQueryChange(event.target.value);
                            }}
                            onKeyDown={(event) => {
                                if (event.key === 'Enter') {
                                    event.preventDefault();
                                    step(event.shiftKey ? -1 : 1);
                                } else if (event.key === 'Escape' && query) {
                                    event.preventDefault();
                                    onQueryChange('');
                                }
                            }}
                            className="min-w-0 flex-1 bg-transparent text-body text-ink outline-none placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden"
                        />
                        {query ? (
                            <button
                                type="button"
                                onClick={() => onQueryChange('')}
                                aria-label={s.clearSearch}
                                className={cx('relative -mr-1 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-pill text-ink-3 ui-hover:bg-hover ui-hover:text-ink', colorTransition, focusRing)}
                            >
                                <X aria-hidden="true" size={16} />
                            </button>
                        ) : null}
                    </div>
                </div>
                {q ? (
                    <div className="flex items-center gap-1">
                        <p className="m-0 min-w-0 flex-1 text-body-sm font-medium text-ink-2 tabular-nums" aria-live="polite">
                            {matches.length ? s.matchOf(Math.min(cursor, matches.length - 1) + 1, matches.length) : s.noMatch}
                        </p>
                        <NavButton label={s.previousMatch} icon={ChevronUp} disabled={!matches.length} onClick={() => step(-1)} />
                        <NavButton label={s.nextMatch} icon={ChevronDown} disabled={!matches.length} onClick={() => step(1)} />
                    </div>
                ) : null}
            </div>

            <ol aria-label={s.transcriptList} className="list-none py-2">
                {segments.map((segment, index) => {
                    const locked = Number.isFinite(lockedFrom) && index >= lockedFrom;
                    const active = index === activeIndex;
                    const time = formatTime(segment.start);
                    return (
                        <li
                            key={`${segment.start}-${index}`}
                            ref={(node) => {
                                if (node) rowRefs.current.set(index, node);
                                else rowRefs.current.delete(index);
                            }}
                        >
                            <button
                                type="button"
                                aria-current={active ? 'true' : undefined}
                                aria-disabled={locked || undefined}
                                aria-label={`${locked ? s.lockedAt(time) : s.seekTo(time)}: ${segment.text}`}
                                onClick={() => (locked ? onLocked(segment.start) : onSeek(segment.start))}
                                className={cx(
                                    'relative flex w-full items-start gap-3 px-5 py-2.5 text-left outline-none',
                                    'ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:-outline-offset-2 ui-focus-visible:outline-focus',
                                    colorTransition,
                                    active ? 'bg-brand-soft' : 'ui-hover:bg-hover',
                                    locked ? 'cursor-not-allowed' : 'cursor-pointer',
                                )}
                            >
                                {active ? <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-brand" /> : null}
                                <span aria-hidden="true" className="flex h-[22px] w-14 shrink-0 items-center gap-1">
                                    {locked ? <Lock size={12} className="shrink-0 text-ink-3" /> : null}
                                    <span className={cx('font-code text-caption font-medium tabular-nums', locked ? 'text-ink-3' : 'text-brand-strong')}>{time}</span>
                                </span>
                                <span
                                    aria-hidden="true"
                                    className={cx(
                                        'min-w-0 flex-1 break-words text-body',
                                        active ? 'font-medium text-ink' : locked ? 'text-ink-3' : 'text-ink-2',
                                    )}
                                >
                                    <Highlighted text={segment.text} query={q} segmentIndex={index} current={current} />
                                </span>
                            </button>
                        </li>
                    );
                })}
            </ol>

            {!following && !q ? (
                <div className="pointer-events-none sticky -bottom-4 z-10 flex justify-center px-4 pb-4">
                    <Button
                        variant="secondary"
                        size="sm"
                        pill
                        className="pointer-events-auto shadow-elev-md"
                        onClick={() => {
                            setFollowing(true);
                            centre(rowRefs.current.get(activeIndex), { smooth: false });
                        }}
                    >
                        {s.followCurrent}
                    </Button>
                </div>
            ) : null}
        </div>
    );
}
