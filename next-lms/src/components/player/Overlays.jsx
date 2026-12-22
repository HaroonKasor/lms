'use client';

import { useEffect, useId, useRef } from 'react';
import Link from 'next/link';
import { Award, FileQuestion, LogIn, Play, RotateCcw, ShieldX, WifiOff } from 'lucide-react';
import { Button, ProgressRing, buttonClasses } from '@/components/ui';
import { formatTime } from './time';
import { s } from './strings';

// Phones: the video is ~200px tall, so prompts use the 40px button size.
const COMPACT = 'max-sm:h-10 max-sm:px-4 max-sm:text-body';

/** Dimmed layer over the video; content centred. */
function Dim({ strength = 'medium', children, labelledBy, role = 'group' }) {
    return (
        <div
            role={role}
            aria-labelledby={labelledBy}
            className={`absolute inset-0 z-20 flex items-center justify-center p-4 ${strength === 'strong' ? 'bg-ink/70' : strength === 'solid' ? 'bg-ink' : 'bg-ink/55'}`}
        >
            {children}
        </div>
    );
}

/** B3.1 — "เคยดูคลิปนี้ถึง 04:10" [เริ่มใหม่] [ดูต่อจาก 04:10] */
export function ResumePrompt({ at, onRestart, onResume }) {
    const titleId = useId();
    const resumeRef = useRef(null);
    useEffect(() => {
        resumeRef.current?.focus({ preventScroll: true });
    }, []);
    const time = formatTime(at);
    return (
        <Dim labelledBy={titleId} role="dialog">
            <div className="flex max-w-full flex-col items-center gap-3 rounded-panel bg-surface p-4 shadow-elev-xl sm:gap-5 sm:p-7">
                <p id={titleId} className="m-0 text-center text-h4 text-ink max-sm:text-body-lg max-sm:font-semibold">{s.resumeTitle(time)}</p>
                <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
                    <Button variant="secondary" size="lg" pill leadingIcon={RotateCcw} onClick={onRestart} className={COMPACT}>
                        {s.resumeRestart}
                    </Button>
                    <Button ref={resumeRef} size="lg" pill leadingIcon={Play} onClick={onResume} className={COMPACT}>
                        {s.resumeContinue(time)}
                    </Button>
                </div>
            </div>
        </Dim>
    );
}

/**
 * B3.4 — next clip countdown. The ring shows the seconds left; with reduced
 * motion it simply steps (no transition), the timer still runs.
 */
export function NextCountdown({ title, remaining, total = 5, onCancel, onPlayNow }) {
    const titleId = useId();
    const playRef = useRef(null);
    useEffect(() => {
        playRef.current?.focus({ preventScroll: true });
    }, []);
    return (
        <Dim strength="strong" labelledBy={titleId}>
            <div className="flex max-w-full flex-col items-center gap-2 text-center sm:gap-4">
                <p className="m-0 text-body-sm font-medium text-on-inverse/75">{s.upNext}</p>
                <p id={titleId} className="m-0 line-clamp-2 max-w-xl text-h3 text-on-inverse max-sm:line-clamp-1 max-sm:text-body-lg max-sm:font-semibold">{title}</p>
                <div className="relative">
                    <ProgressRing
                        value={remaining}
                        max={total}
                        size={72}
                        stroke={4}
                        showValue={false}
                        tone="inverse"
                        label={s.countdownLabel(remaining)}
                    />
                    <span aria-hidden="true" className="absolute inset-0 flex items-center justify-center text-stat text-on-inverse tabular-nums">
                        {remaining}
                    </span>
                </div>
                <p className="sr-only" aria-live="polite">{s.countdownLabel(remaining)}</p>
                <div className="flex flex-wrap items-center justify-center gap-3">
                    <Button variant="secondary" size="lg" pill onClick={onCancel} className={COMPACT}>
                        {s.cancel}
                    </Button>
                    <Button ref={playRef} size="lg" pill leadingIcon={Play} onClick={onPlayNow} className={COMPACT}>
                        {s.playNow}
                    </Button>
                </div>
            </div>
        </Dim>
    );
}

/**
 * The last clip (or a cancelled countdown) ended: offer a replay, and the
 * course summary (B5.1) once the whole course is finished.
 */
export function EndedPanel({ onReplay, completionHref = null }) {
    const titleId = useId();
    return (
        <Dim strength="strong" labelledBy={titleId}>
            <div className="flex flex-col items-center gap-4 text-center">
                <p id={titleId} className="m-0 text-h4 text-on-inverse">{s.clipEnded}</p>
                <div className="flex flex-wrap items-center justify-center gap-2 sm:gap-3">
                    <Button variant="secondary" size="lg" pill leadingIcon={RotateCcw} onClick={onReplay} className={COMPACT}>
                        {s.replay}
                    </Button>
                    {completionHref ? (
                        <Link href={completionHref} className={`${buttonClasses({ size: 'lg', pill: true })} ${COMPACT}`}>
                            <Award aria-hidden="true" size={18} />
                            {s.viewCompletion}
                        </Link>
                    ) : null}
                </div>
            </div>
        </Dim>
    );
}

const ERRORS = {
    network: { Icon: WifiOff, title: s.errorNetwork },
    removed: { Icon: FileQuestion, title: s.errorRemoved },
    forbidden: { Icon: ShieldX, title: s.errorForbidden },
    session: { Icon: LogIn, title: s.errorSession },
};

/**
 * B6.2 (network → retry) and B6.3 (removed → back to course); a 403 says
 * "no access" and a 401 asks to sign in again — never the same words.
 */
export function MediaError({ kind, courseHref, loginHref, onRetry }) {
    const { Icon, title } = ERRORS[kind] || ERRORS.network;
    return (
        <Dim strength="solid" role="alert">
            <div className="flex flex-col items-center gap-3 text-center">
                <Icon aria-hidden="true" size={40} strokeWidth={1.75} className="text-on-inverse" />
                <p className="m-0 text-h4 text-on-inverse">{title}</p>
                <span className="h-1" aria-hidden="true" />
                {kind === 'network' ? (
                    <Button size="lg" pill leadingIcon={RotateCcw} onClick={onRetry}>
                        {s.retry}
                    </Button>
                ) : kind === 'session' ? (
                    <a href={loginHref} className={buttonClasses({ size: 'lg', pill: true })}>
                        {s.signInAgain}
                    </a>
                ) : (
                    <Link href={courseHref} className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>
                        {s.backToCourse}
                    </Link>
                )}
            </div>
        </Dim>
    );
}
