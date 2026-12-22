'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, Lock } from 'lucide-react';
import PlayerShell from '@/components/shells/PlayerShell';
import { Button, EmptyState, cx } from '@/components/ui';
import Controls from './Controls';
import Html5Media from './Html5Media';
import YouTubeMedia from './YouTubeMedia';
import LessonsPanel from './LessonsPanel';
import TranscriptPanel from './TranscriptPanel';
import NotesPanel from './NotesPanel';
import SaveBanner from './SaveBanner';
import { EndedPanel, MediaError, NextCountdown, ResumePrompt } from './Overlays';
import useCountdown from './useCountdown';
import useNotes from './useNotes';
import useChat from './useChat';
import AiPanel from './AiPanel';
import { buildChatContext } from './chat';
import { createProgressSaver } from './progressSaver';
import { postProgress } from './progressApi';
import { canOpen, courseCounts, lessonStates } from './playlist';
import { resumeDecision, resumeTarget } from './resume';
import { MAX_PLAYBACK_STEP, SEEK_SLACK, advanceFurthest, allowedMax, clampSeek } from './seek';
import { findActiveIndex } from './transcript';
import { s } from './strings';

const COUNTDOWN_SECONDS = 5;
const NOTICE_MS = 2500;
const KEY_STEP = 5;

function initialProgress(items) {
    return Object.fromEntries(items.map((item) => [item.key, { completed: item.completed, maxPositionSec: item.maxPositionSec }]));
}

/**
 * Work out how clip `index` opens: resume prompt, deep-link start, or 0.
 * Pure: returns the clip state and the cue for the media once it is ready.
 */
function planClip({ items, progress, noSkip, index, startAt = null, autoplay = false, nonce = 0 }) {
    const item = items[index];
    const row = progress[item.key] || { completed: false, maxPositionSec: 0 };
    const allowed = allowedMax({ noSkip, completed: row.completed, furthest: row.maxPositionSec });
    const decision = resumeDecision({
        position: row.maxPositionSec,
        duration: item.durationSec,
        completed: row.completed,
        startAt,
        allowed,
    });
    let overlay = null;
    if (item.type === 'UNSUPPORTED') overlay = { type: 'error', kind: 'removed' };
    else if (decision.mode === 'prompt') overlay = { type: 'resume', at: decision.at };
    const at = decision.mode === 'start' ? decision.at : 0;
    return {
        clip: { index, nonce, startAt: at, overlay },
        cue: { at, play: autoplay && decision.mode === 'start' },
        furthest: row.maxPositionSec,
        blocked: decision.mode === 'start' && decision.blocked,
    };
}

function initialIndex(items, progress, noSkip, resumeKey, startClip) {
    const resumeIndex = Math.max(0, items.findIndex((item) => item.key === resumeKey));
    if (!startClip) return resumeIndex;
    const wanted = items.findIndex((item) => item.key === startClip);
    if (wanted < 0) return resumeIndex;
    const merged = items.map((item) => ({ ...item, ...progress[item.key] }));
    return canOpen(lessonStates(merged, items[resumeIndex]?.key, noSkip), wanted) ? wanted : resumeIndex;
}

/**
 * /courses/[id]/play — media-course player (B3.1, B3.2, B3.4, B4.3, B6.2–B6.4).
 * PlayerShell gives the top bar and the tabbed side panel; this component owns
 * the clip, the no-skip clamp, progress saving and the panels' data.
 */
export default function PlayerView({ course, player, companions = null, startAt = null, startClip = null, initialTab = 'lessons' }) {
    const { items, noSkip } = player;
    const courseHref = `/courses/${course.id}`;

    const [progress, setProgress] = useState(() => initialProgress(items));
    const [first] = useState(() => (items.length
        ? planClip({
            items,
            progress: initialProgress(items),
            noSkip,
            index: initialIndex(items, initialProgress(items), noSkip, player.resume?.key, startClip),
            startAt,
        })
        : null));
    const [clip, setClip] = useState(first?.clip || { index: 0, nonce: 0, startAt: 0, overlay: null });
    const [time, setTime] = useState(first?.clip.startAt || 0);
    const [duration, setDuration] = useState(items[first?.clip.index ?? 0]?.durationSec || 0);
    const [furthest, setFurthest] = useState(first?.furthest || 0);
    const [playing, setPlaying] = useState(false);
    const [muted, setMuted] = useState(false);
    const [captions, setCaptions] = useState(false);
    const [fullscreen, setFullscreen] = useState(false);
    const [notice, setNotice] = useState(Boolean(first?.blocked));
    const [save, setSave] = useState({ status: 'ok', message: null });
    const [query, setQuery] = useState('');
    const notes = useNotes(course.id);
    const router = useRouter();
    // Finished before this visit: no automatic hand-off to the summary page.
    const [completedOnArrival] = useState(() => items.length > 0 && items.every((item) => item.completed));
    const [courseCompleted, setCourseCompleted] = useState(false);

    const mediaRef = useRef(null);
    const frameRef = useRef(null);
    const saverRef = useRef(null);
    const readyRef = useRef(false);
    const playingRef = useRef(false);
    const lastTimeRef = useRef(null);
    const cueRef = useRef(first?.cue || { at: 0, play: false });
    const furthestRef = useRef(first?.furthest || 0);
    const durationRef = useRef(items[first?.clip.index ?? 0]?.durationSec || 0);
    const progressRef = useRef(progress);
    const noticeTimer = useRef(null);

    const index = clip.index;
    const item = items[index] || null;
    const itemKey = item?.key ?? null;
    const mediaItemId = item?.mediaItemId ?? null;

    useEffect(() => {
        progressRef.current = progress;
    }, [progress]);

    const merged = items.map((entry) => ({ ...entry, ...progress[entry.key] }));
    const states = lessonStates(merged, itemKey, noSkip);
    const counts = courseCounts(merged);
    const courseFinished = courseCompleted || (counts.total > 0 && counts.done === counts.total);
    const completionHref = `/courses/${course.id}/complete`;
    const lastClipEnded = clip.overlay?.type === 'ended' && clip.index === items.length - 1;

    // B5.1: the save that completes the course, then the last clip ends → the summary page.
    useEffect(() => {
        if (courseCompleted && !completedOnArrival && lastClipEnded) router.push(completionHref);
    }, [courseCompleted, completedOnArrival, lastClipEnded, router, completionHref]);
    const row = item ? progress[item.key] : null;
    const allowed = allowedMax({ noSkip, completed: Boolean(row?.completed), furthest });

    const flashNotice = useCallback(() => {
        clearTimeout(noticeTimer.current);
        setNotice(true);
        noticeTimer.current = setTimeout(() => setNotice(false), NOTICE_MS);
    }, []);

    useEffect(() => {
        if (!first?.blocked) return undefined;
        noticeTimer.current = setTimeout(() => setNotice(false), NOTICE_MS);
        return () => clearTimeout(noticeTimer.current);
    }, [first]);

    const currentAllowed = () => allowedMax({
        noSkip,
        completed: Boolean(progressRef.current[itemKey]?.completed),
        furthest: furthestRef.current,
    });

    // ── progress saving: one scheduler per clip ───────────────────────────
    useEffect(() => {
        if (!itemKey || !mediaItemId) return undefined;
        const saver = createProgressSaver({
            send: (payload, { keepalive }) => postProgress({ mediaCourseId: course.mediaCourseId, mediaItemId, courseId: course.id, ...payload }, { keepalive }),
            onSaved: (body) => {
                if (body?.courseCompleted === true) setCourseCompleted(true);
                // The route answers { progress: row, courseCompleted, courseProgressPercent };
                // a flat row (as the spec words it) is accepted too.
                const data = body?.progress && typeof body.progress === 'object' ? body.progress : body;
                if (!data || Number(data.mediaItemId) !== mediaItemId) return;
                setProgress((prev) => {
                    const before = prev[itemKey] || { completed: false, maxPositionSec: 0 };
                    return {
                        ...prev,
                        [itemKey]: {
                            completed: before.completed || Boolean(data.completed),
                            maxPositionSec: Math.max(before.maxPositionSec, Number(data.maxPositionSec) || 0),
                        },
                    };
                });
            },
            onStatus: (status, info) => setSave({ status, message: info?.error?.message || null }),
        });
        saverRef.current = saver;
        return () => {
            saver.dispose();
            if (saverRef.current === saver) saverRef.current = null;
        };
    }, [itemKey, mediaItemId, course.mediaCourseId, course.id]);

    useEffect(() => {
        const onVisibility = () => {
            if (document.visibilityState === 'hidden') saverRef.current?.flushOnHide();
        };
        const onPageHide = () => saverRef.current?.flushOnHide();
        document.addEventListener('visibilitychange', onVisibility);
        window.addEventListener('pagehide', onPageHide);
        return () => {
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('pagehide', onPageHide);
        };
    }, []);

    useEffect(() => {
        const onChange = () => setFullscreen(Boolean(frameRef.current) && document.fullscreenElement === frameRef.current);
        document.addEventListener('fullscreenchange', onChange);
        return () => document.removeEventListener('fullscreenchange', onChange);
    }, []);

    useEffect(() => () => clearTimeout(noticeTimer.current), []);

    // ── clip switching ───────────────────────────────────────────────────
    const openClip = (nextIndex, { autoplay = false, at = null } = {}) => {
        if (nextIndex < 0 || nextIndex >= items.length) return;
        const plan = planClip({ items, progress: progressRef.current, noSkip, index: nextIndex, startAt: at, autoplay, nonce: clip.nonce + 1 });
        readyRef.current = false;
        playingRef.current = false;
        lastTimeRef.current = null;
        cueRef.current = plan.cue;
        furthestRef.current = plan.furthest;
        durationRef.current = items[nextIndex].durationSec || 0;
        setClip(plan.clip);
        setTime(plan.clip.startAt);
        setDuration(items[nextIndex].durationSec || 0);
        setFurthest(plan.furthest);
        setPlaying(false);
        setSave({ status: 'ok', message: null });
        if (plan.blocked) flashNotice();
    };

    const goTo = (nextIndex, options) => {
        if (nextIndex === index || !canOpen(states, nextIndex)) return;
        openClip(nextIndex, options);
    };

    const nextIndex = index + 1 < items.length ? index + 1 : null;
    const nextOpen = nextIndex !== null && canOpen(states, nextIndex);

    const countdownActive = clip.overlay?.type === 'countdown';
    const remaining = useCountdown({
        active: countdownActive,
        seconds: COUNTDOWN_SECONDS,
        onDone: () => {
            if (nextIndex !== null) openClip(nextIndex, { autoplay: true });
        },
    });

    // ── media events ─────────────────────────────────────────────────────
    const onReady = useCallback(({ duration: d } = {}) => {
        readyRef.current = true;
        if (Number(d) > 0) {
            durationRef.current = Number(d);
            setDuration(Number(d));
        }
        const cue = cueRef.current;
        cueRef.current = { at: cue.at, play: false };
        lastTimeRef.current = cue.at;
        // YouTube opens at `start` already; an MP4 is cued here.
        if (cue.at > 0 && items[index]?.type === 'MP4') mediaRef.current?.cue(cue.at);
        if (cue.play) mediaRef.current?.play();
    }, [index, items]);

    const onTime = useCallback((t, d) => {
        const dur = Number(d);
        if (dur > 0 && Math.abs(dur - durationRef.current) > 0.5) {
            durationRef.current = dur;
            setDuration(dur);
        }
        const prev = lastTimeRef.current;
        lastTimeRef.current = t;
        if (playingRef.current && prev !== null) {
            const limit = currentAllowed();
            // A jump we did not make (never through our controls): pull it back.
            if (Number.isFinite(limit) && t > limit + SEEK_SLACK + MAX_PLAYBACK_STEP) {
                mediaRef.current?.seek(limit);
                lastTimeRef.current = limit;
                setTime(limit);
                flashNotice();
                return;
            }
            const step = t - prev;
            const delta = step > 0 && step <= MAX_PLAYBACK_STEP ? step : 0;
            const next = advanceFurthest({ furthest: furthestRef.current, previous: prev, current: t });
            if (next !== furthestRef.current) {
                furthestRef.current = next;
                setFurthest(next);
            }
            saverRef.current?.record({ position: t, delta, duration: durationRef.current });
        }
        setTime(t);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [itemKey, noSkip, flashNotice]);

    const onPlayState = useCallback((isPlaying) => {
        playingRef.current = isPlaying;
        setPlaying(isPlaying);
        if (isPlaying) {
            lastTimeRef.current = mediaRef.current?.getTime?.() ?? lastTimeRef.current;
            setClip((prev) => (prev.overlay && prev.overlay.type !== 'error' ? { ...prev, overlay: null } : prev));
        } else {
            saverRef.current?.flush('pause');
        }
    }, []);

    const onEnded = useCallback(() => {
        playingRef.current = false;
        setPlaying(false);
        const end = durationRef.current || lastTimeRef.current || 0;
        const next = advanceFurthest({ furthest: furthestRef.current, previous: lastTimeRef.current, current: end });
        furthestRef.current = next;
        setFurthest(next);
        setTime(end);
        saverRef.current?.record({ position: end, duration: durationRef.current });
        saverRef.current?.flush('ended');
        // Server completion arrives with the save; locally the clip is done
        // when it was watched to the end, which is enough to offer the next one.
        const watched = !noSkip || progressRef.current[itemKey]?.completed || (durationRef.current > 0 && next >= durationRef.current * 0.95);
        const hasNext = index + 1 < items.length;
        setClip((prev) => ({ ...prev, overlay: { type: hasNext && watched ? 'countdown' : 'ended' } }));
    }, [index, itemKey, items.length, noSkip]);

    const onError = useCallback((kind) => {
        playingRef.current = false;
        setPlaying(false);
        setClip((prev) => ({ ...prev, overlay: { type: 'error', kind } }));
    }, []);

    // ── commands ─────────────────────────────────────────────────────────
    const seek = (target, { play = false } = {}) => {
        const { time: t, blocked } = clampSeek(target, { allowed: currentAllowed(), duration: durationRef.current || Infinity });
        if (blocked) flashNotice();
        if (!readyRef.current) {
            cueRef.current = { at: t, play };
            return;
        }
        mediaRef.current?.seek(t);
        lastTimeRef.current = t;
        setTime(t);
        if (clip.overlay && clip.overlay.type !== 'error' && clip.overlay.type !== 'resume') setClip((prev) => ({ ...prev, overlay: null }));
        if (play && !playingRef.current) mediaRef.current?.play();
    };

    const togglePlay = () => {
        if (!item || clip.overlay?.type === 'error' || clip.overlay?.type === 'resume') return;
        if (playingRef.current) {
            mediaRef.current?.pause();
            return;
        }
        if (clip.overlay?.type === 'ended' || clip.overlay?.type === 'countdown') {
            seek(0, { play: true });
            return;
        }
        if (!readyRef.current) {
            cueRef.current = { ...cueRef.current, play: true };
            return;
        }
        mediaRef.current?.play();
    };

    const chooseResume = (choice) => {
        const at = resumeTarget(choice, clip.overlay?.at);
        setClip((prev) => ({ ...prev, overlay: null }));
        if (!readyRef.current) {
            cueRef.current = { at, play: true };
            return;
        }
        mediaRef.current?.seek(at);
        lastTimeRef.current = at;
        setTime(at);
        mediaRef.current?.play();
    };

    const toggleMute = () => {
        const next = !muted;
        mediaRef.current?.setMuted(next);
        setMuted(next);
    };

    const toggleFullscreen = () => {
        try {
            if (document.fullscreenElement) document.exitFullscreen?.();
            else frameRef.current?.requestFullscreen?.();
        } catch {
            // Full screen refused (iframe policy / iOS); nothing to undo.
        }
    };

    const retryMedia = () => {
        const at = lastTimeRef.current || 0;
        readyRef.current = false;
        playingRef.current = false;
        cueRef.current = { at, play: false };
        setClip((prev) => ({ ...prev, nonce: prev.nonce + 1, startAt: at, overlay: null }));
    };

    const segments = item?.transcript.segments || [];
    const hasCaptions = segments.length > 0;

    const onFrameKeyDown = (event) => {
        if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
        const tag = event.target?.tagName;
        if (tag === 'INPUT' || tag === 'TEXTAREA') return;
        const onControl = event.target !== event.currentTarget && (tag === 'BUTTON' || tag === 'A');
        const key = event.key.length === 1 ? event.key.toLowerCase() : event.key;
        if ((key === ' ' || key === 'Enter') && onControl) return;
        if (key === ' ' || key === 'k') {
            event.preventDefault();
            togglePlay();
        } else if (key === 'ArrowLeft' || key === 'ArrowRight') {
            if (clip.overlay?.type === 'resume' || clip.overlay?.type === 'error') return;
            event.preventDefault();
            const base = mediaRef.current?.getTime?.() ?? time;
            seek(base + (key === 'ArrowRight' ? KEY_STEP : -KEY_STEP));
        } else if (key === 'c') {
            if (hasCaptions) setCaptions((value) => !value);
        } else if (key === 'm') {
            toggleMute();
        } else if (key === 'f') {
            toggleFullscreen();
        }
    };

    const onSeekNote = (note) => {
        const at = Number.isFinite(Number(note?.positionSeconds)) ? Number(note.positionSeconds) : null;
        const target = Number(note?.mediaItemId) > 0 ? items.findIndex((entry) => entry.mediaItemId === Number(note.mediaItemId)) : -1;
        if (target >= 0 && target !== index) {
            goTo(target, { autoplay: true, at });
            return;
        }
        if (at !== null) seek(at, { play: true });
    };

    const getTime = useCallback(() => mediaRef.current?.getTime?.() ?? lastTimeRef.current ?? 0, []);

    // What the AI tab is told when a question is sent (titles + position only).
    const getChatContext = useCallback(() => {
        const current = items[index];
        const at = getTime();
        const lines = current?.transcript.segments || [];
        const line = lines[findActiveIndex(lines, at, { strict: true })]?.text || '';
        const outline = items.map((entry) => ({ ...entry, completed: Boolean(progressRef.current[entry.key]?.completed) }));
        return { context: buildChatContext({ course, item: current, index, items: outline }), duration: durationRef.current, time: at, line };
    }, [course, getTime, index, items]);
    const chat = useChat(getChatContext);

    // ── render ───────────────────────────────────────────────────────────
    const progressBar = { done: counts.done, total: counts.total, percent: counts.percent };

    if (!item) {
        return (
            <PlayerShell backHref={courseHref} title={course.title} progress={progressBar}>
                <EmptyState title={s.lessonsEmpty} />
            </PlayerShell>
        );
    }

    const activeIndex = findActiveIndex(segments, time);
    const captionIndex = captions ? findActiveIndex(segments, time, { strict: true }) : -1;
    const lockedFrom = Number.isFinite(allowed) ? findActiveIndex(segments, allowed + SEEK_SLACK) + 1 : Infinity;
    const overlay = clip.overlay;
    const nextLocked = nextIndex !== null && !nextOpen;
    const mediaKey = `${item.key}-${clip.nonce}`;
    const loginHref = `/login?next=${encodeURIComponent(`/courses/${course.id}/play`)}`;

    const mediaProps = {
        ref: mediaRef,
        title: item.title,
        poster: item.posterUrl,
        onReady,
        onTime,
        onPlayState,
        onEnded,
        onError,
    };

    const panelTabs = [
        { value: 'lessons', label: s.tabLessons, content: <LessonsPanel items={items} states={states} onOpen={(i) => goTo(i, { autoplay: true })} courseId={course.id} companions={companions} /> },
        {
            value: 'transcript',
            label: s.tabTranscript,
            content: (
                <TranscriptPanel
                    key={item.key}
                    status={item.transcript.status}
                    segments={segments}
                    activeIndex={activeIndex}
                    lockedFrom={lockedFrom}
                    query={query}
                    onQueryChange={setQuery}
                    onSeek={(t) => seek(t, { play: true })}
                    onLocked={() => flashNotice()}
                />
            ),
        },
        {
            value: 'notes',
            label: s.tabNotes,
            content: <NotesPanel courseId={course.id} mediaItemId={item.mediaItemId} notes={notes} getTime={getTime} onSeekNote={onSeekNote} />,
        },
        { value: 'ai', label: s.tabAi, content: <AiPanel chat={chat} onSeek={(t) => seek(t, { play: true })} /> },
    ];

    return (
        <PlayerShell backHref={courseHref} title={course.title} progress={progressBar} panelTabs={panelTabs} defaultTab={initialTab}>
            <div className="mx-auto flex w-full flex-col gap-5 lg:max-w-[calc((100dvh-17rem)*16/9)]">
                <SaveBanner status={save.status} message={save.message} onRetry={() => saverRef.current?.retryNow()} />

                <div
                    ref={frameRef}
                    role="region"
                    aria-label={s.videoRegion(item.title)}
                    tabIndex={0}
                    onKeyDown={onFrameKeyDown}
                    className={cx(
                        'relative flex flex-col overflow-hidden bg-ink outline-none',
                        fullscreen ? 'h-full w-full' : 'rounded-control',
                        'ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:outline-offset-2 ui-focus-visible:outline-focus',
                    )}
                >
                    <div className={cx('relative w-full', fullscreen ? 'min-h-0 flex-1' : 'aspect-video')}>
                        {item.type === 'MP4' ? <Html5Media key={mediaKey} mediaItemId={item.mediaItemId} {...mediaProps} /> : null}
                        {item.type === 'YOUTUBE' ? <YouTubeMedia key={mediaKey} youtubeId={item.youtubeId} start={clip.startAt} {...mediaProps} /> : null}

                        {captionIndex >= 0 && !overlay ? (
                            <div className="pointer-events-none absolute inset-x-0 bottom-3 z-10 flex justify-center px-4">
                                <p className="m-0 max-w-[90%] rounded-control-sm bg-ink/80 px-3 py-1.5 text-center text-body-lg text-on-inverse">
                                    {segments[captionIndex].text}
                                </p>
                            </div>
                        ) : null}

                        {overlay?.type === 'resume' ? (
                            <ResumePrompt at={overlay.at} onRestart={() => chooseResume('restart')} onResume={() => chooseResume('resume')} />
                        ) : null}
                        {overlay?.type === 'countdown' && nextIndex !== null ? (
                            <NextCountdown
                                title={s.lessonTitle(nextIndex + 1, items[nextIndex].title)}
                                remaining={remaining}
                                total={COUNTDOWN_SECONDS}
                                onCancel={() => setClip((prev) => ({ ...prev, overlay: null }))}
                                onPlayNow={() => openClip(nextIndex, { autoplay: true })}
                            />
                        ) : null}
                        {overlay?.type === 'ended' ? (
                            <EndedPanel onReplay={() => seek(0, { play: true })} completionHref={courseFinished && nextIndex === null ? completionHref : null} />
                        ) : null}
                        {overlay?.type === 'error' ? (
                            <MediaError kind={overlay.kind} courseHref={courseHref} loginHref={loginHref} onRetry={retryMedia} />
                        ) : null}
                    </div>

                    <Controls
                        playing={playing}
                        muted={muted}
                        time={time}
                        duration={duration}
                        allowed={allowed}
                        notice={notice}
                        captions={captions}
                        hasCaptions={hasCaptions}
                        fullscreen={fullscreen}
                        disabled={overlay?.type === 'error'}
                        onTogglePlay={togglePlay}
                        onToggleMute={toggleMute}
                        onSeek={(t) => seek(t)}
                        onToggleCaptions={() => setCaptions((value) => !value)}
                        onToggleFullscreen={toggleFullscreen}
                    />
                    <p className="sr-only" aria-live="polite">{notice ? s.noSkipBlocked : ''}</p>
                </div>

                <div className="flex flex-wrap items-center gap-4">
                    <div className="flex min-w-0 flex-1 basis-60 flex-col gap-0.5">
                        <p className="m-0 text-caption font-medium text-ink-2">{s.clipOf(index + 1, items.length)}</p>
                        <h2 className="m-0 break-words text-h3 text-ink">{item.title}</h2>
                    </div>
                    <div className="flex gap-3 max-sm:w-full max-sm:[&>*]:flex-1">
                        <Button variant="secondary" size="lg" pill leadingIcon={ChevronLeft} disabled={index === 0} onClick={() => goTo(index - 1, { autoplay: true })}>
                            {s.previousClip}
                        </Button>
                        {nextIndex === null || nextLocked ? (
                            // Figma 158:6645: the unavailable next clip is a muted pill (lock when locked).
                            <button
                                type="button"
                                disabled
                                className="inline-flex h-11 shrink-0 cursor-not-allowed items-center justify-center gap-2 whitespace-nowrap rounded-pill bg-muted px-5 text-body-lg font-medium text-ink-disabled"
                            >
                                {nextLocked ? <Lock aria-hidden="true" size={18} /> : null}
                                {s.nextClip}
                                {nextLocked ? <span className="sr-only">{`, ${s.nextClipLocked}`}</span> : null}
                            </button>
                        ) : (
                            <Button size="lg" pill onClick={() => goTo(nextIndex, { autoplay: true })}>
                                {s.nextClip}
                            </Button>
                        )}
                    </div>
                </div>
            </div>
        </PlayerShell>
    );
}
