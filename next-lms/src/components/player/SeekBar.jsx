'use client';

import { useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import { cx } from '@/components/ui';
import { formatTime } from './time';
import { s } from './strings';

const STEP = 5;

function pct(value, duration) {
    if (!(duration > 0)) return 0;
    return Math.max(0, Math.min(100, (value / duration) * 100));
}

/**
 * Learner/SeekBar (156:772) on the dark control bar.
 * NoSkip: blue = played, light = watched (seekable), white tick = furthest
 * watched point, dashed = not watched yet (locked). Free: played + rest.
 * Every request goes to `onSeek(t)`; the player clamps it and, when it was
 * past the furthest point, raises `notice` (the "ยังข้ามไปช่วงนี้ไม่ได้" chip).
 */
export default function SeekBar({ time, duration, allowed, notice, onSeek, disabled }) {
    const barRef = useRef(null);
    const [drag, setDrag] = useState(null);
    const [hoverLocked, setHoverLocked] = useState(false);
    const dur = Number(duration) > 0 ? Number(duration) : 0;
    const limited = Number.isFinite(allowed) && dur > 0;
    const shown = drag ?? time;
    const playedPct = pct(shown, dur);
    const allowedPct = limited ? pct(allowed, dur) : 100;

    const timeAt = (clientX) => {
        const rect = barRef.current?.getBoundingClientRect();
        if (!rect || rect.width <= 0 || !dur) return 0;
        return Math.max(0, Math.min(1, (clientX - rect.left) / rect.width)) * dur;
    };

    const onPointerDown = (event) => {
        if (disabled || !dur || event.button > 0) return;
        event.currentTarget.setPointerCapture?.(event.pointerId);
        setDrag(timeAt(event.clientX));
    };
    const onPointerMove = (event) => {
        if (limited) setHoverLocked(timeAt(event.clientX) > allowed + 1);
        if (drag === null) return;
        setDrag(timeAt(event.clientX));
    };
    const onPointerUp = (event) => {
        if (drag === null) return;
        const target = timeAt(event.clientX);
        setDrag(null);
        onSeek?.(target);
    };

    const onKeyDown = (event) => {
        if (disabled || !dur) return;
        const map = {
            ArrowLeft: time - STEP,
            ArrowDown: time - STEP,
            ArrowRight: time + STEP,
            ArrowUp: time + STEP,
            PageDown: time - dur / 10,
            PageUp: time + dur / 10,
            Home: 0,
            End: dur,
        };
        if (!(event.key in map)) return;
        event.preventDefault();
        event.stopPropagation();
        onSeek?.(map[event.key]);
    };

    const showNotice = limited && (notice || hoverLocked);

    return (
        <div className="relative px-1">
            {showNotice ? (
                <div
                    className="pointer-events-none absolute bottom-full z-10 mb-2 flex -translate-x-1/2 items-center gap-1.5 whitespace-nowrap rounded-tag bg-surface py-1.5 pl-2.5 pr-3 text-caption font-medium text-ink shadow-elev-md"
                    style={{ left: `clamp(84px, ${allowedPct}%, calc(100% - 84px))` }}
                >
                    <Lock aria-hidden="true" size={14} className="text-ink-icon" />
                    {s.noSkipBlocked}
                    <span aria-hidden="true" className="absolute left-1/2 top-full size-2 -translate-x-1/2 -translate-y-1 rotate-45 bg-surface" />
                </div>
            ) : null}
            <div
                ref={barRef}
                role="slider"
                tabIndex={disabled ? -1 : 0}
                aria-label={s.seekLabel}
                aria-valuemin={0}
                aria-valuemax={Math.round(dur)}
                aria-valuenow={Math.round(Math.min(shown, dur || shown))}
                aria-valuetext={s.seekValue(formatTime(shown), formatTime(dur))}
                aria-disabled={disabled || undefined}
                onPointerDown={onPointerDown}
                onPointerMove={onPointerMove}
                onPointerUp={onPointerUp}
                onPointerCancel={() => setDrag(null)}
                onPointerLeave={() => setHoverLocked(false)}
                onKeyDown={onKeyDown}
                className={cx(
                    'group relative flex h-5 w-full touch-none items-center rounded-pill outline-none',
                    disabled ? 'cursor-default' : 'cursor-pointer',
                    'ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:outline-offset-2 ui-focus-visible:outline-on-inverse',
                )}
            >
                <span aria-hidden="true" className="absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 overflow-hidden rounded-pill">
                    {/* Seekable (watched) part */}
                    <span className="absolute inset-y-0 left-0 bg-on-inverse/45" style={{ width: `${allowedPct}%` }} />
                    {/* Locked part: dashed */}
                    {limited ? (
                        <span
                            className="absolute inset-y-0 right-0 opacity-60"
                            style={{
                                left: `${allowedPct}%`,
                                backgroundImage: 'repeating-linear-gradient(to right, var(--color-on-inverse) 0 2px, transparent 2px 6px)',
                            }}
                        />
                    ) : null}
                    {/* Played */}
                    <span className="absolute inset-y-0 left-0 bg-brand" style={{ width: `${playedPct}%` }} />
                </span>
                {limited && allowedPct < 100 ? (
                    <span aria-hidden="true" className="absolute top-1/2 h-3.5 w-0.5 -translate-x-1/2 -translate-y-1/2 rounded-[1px] bg-on-inverse" style={{ left: `${allowedPct}%` }} />
                ) : null}
                <span
                    aria-hidden="true"
                    className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-pill bg-on-inverse shadow-elev-sm"
                    style={{ left: `${playedPct}%` }}
                />
            </div>
        </div>
    );
}
