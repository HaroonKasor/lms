'use client';

import { useEffect, useReducer, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowRight, CircleAlert, Clock } from 'lucide-react';
import { buttonClasses, cx } from '@/components/ui';
import Cover from '@/components/ui/Cover';
import Skeleton from '@/components/ui/Skeleton';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { formatMinutes, LEVEL_LABELS } from '@/components/ui/format';
import { apiFetch } from '@/lib/client/apiFetch';
import { MAX_MESSAGE, finderReducer, initialFinderState, inputMode, waitText } from './finderMachine';
import { AiTag, ArrowLink, DotRow } from './parts';
import { landingStrings } from './strings';

const s = landingStrings.finder;
const SUGGEST_DELAY_MS = 300;
const SUGGEST_LIMIT = 3;

/** Same-site catalogue search link for "ค้นหาแบบปกติ" / "ดูผลค้นหาทั้งหมด". */
export function searchHref(text) {
    const q = String(text || '').trim();
    return q && q.length <= 100 ? `/courses?q=${encodeURIComponent(q)}` : '/courses';
}

function errorText(error) {
    if (!error) return '';
    if (error.kind === 'rateLimited') return s.rateLimited(waitText(error.retryAfter, s));
    if (error.kind === 'dailyCap') return s.dailyCap;
    if (error.kind === 'invalid') return s.invalid;
    return s.failed;
}

/**
 * Hero AI course finder (Figma 402:11207 idle, H1–H3b). The box is one
 * field: short keywords show instant catalogue results as you type
 * (debounced, never the AI); Enter or the arrow asks the AI
 * (POST /api/course-finder). The AI reply is rendered as plain text.
 *
 * `title` is the server-rendered h1; `preview` is the idle answer card.
 */
export default function AiFinder({ title, preview }) {
    const [text, setText] = useState('');
    const [state, dispatch] = useReducer(finderReducer, initialFinderState);
    const [suggest, setSuggest] = useState({ query: '', items: [], total: 0 });
    const askRef = useRef(null);
    const inputRef = useRef(null);

    const mode = inputMode(text);
    const trimmed = text.trim();
    const active = trimmed !== '' || state.status !== 'idle';

    // H1 instant results: catalogue search for short keywords only, debounced
    // and cancelled on every keystroke, so typing never floods the API.
    useEffect(() => {
        if (mode !== 'keyword' || trimmed.length < 2) return undefined;
        const controller = new AbortController();
        const timer = setTimeout(async () => {
            const result = await apiFetch(`/api/catalog/courses?q=${encodeURIComponent(trimmed)}&pageSize=${SUGGEST_LIMIT}`, { signal: controller.signal });
            if (controller.signal.aborted) return;
            setSuggest(result.ok
                ? { query: trimmed, items: Array.isArray(result.data?.items) ? result.data.items : [], total: Number(result.data?.total) || 0 }
                : { query: trimmed, items: [], total: 0 });
        }, SUGGEST_DELAY_MS);
        return () => {
            clearTimeout(timer);
            controller.abort();
        };
    }, [mode, trimmed]);

    useEffect(() => () => askRef.current?.abort(), []);

    const ask = async (raw) => {
        const message = String(raw || '').trim();
        if (!message || message.length > MAX_MESSAGE || state.status === 'thinking') return;
        askRef.current?.abort();
        const controller = new AbortController();
        askRef.current = controller;
        dispatch({ type: 'SUBMIT', message });
        const result = await apiFetch('/api/course-finder', { method: 'POST', body: { message }, signal: controller.signal });
        if (controller.signal.aborted || result.error?.code === 'ABORTED') return;
        if (result.ok) dispatch({ type: 'SUCCESS', data: result.data });
        else dispatch({ type: 'FAILURE', error: result.error });
    };

    const onSubmit = (event) => {
        event.preventDefault();
        ask(text);
    };

    const onKeyDown = (event) => {
        if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing) return;
        event.preventDefault();
        ask(text);
    };

    const pickChip = (chip) => {
        setText(chip);
        ask(chip);
        inputRef.current?.focus();
    };

    const showSuggestions = state.status !== 'thinking'
        && mode === 'keyword'
        && trimmed !== state.message
        && suggest.query === trimmed
        && suggest.items.length > 0;

    let panel = null;
    if (state.status === 'thinking') panel = <ThinkingPanel />;
    else if (showSuggestions) panel = <Suggestions items={suggest.items} total={suggest.total} query={trimmed} />;
    else if (state.status === 'result') panel = <ResultPanel result={state.result} message={state.message} />;
    else if (state.status === 'error') panel = <ErrorPanel error={state.error} message={state.message} onRetry={() => ask(state.message)} />;

    let announcement = '';
    if (state.status === 'thinking') announcement = s.thinking;
    else if (state.status === 'result') announcement = s.announceResult((state.result?.courses.length || 0) + (state.result?.paths.length || 0));
    else if (state.status === 'error') announcement = errorText(state.error);

    const canSend = trimmed !== '' && state.status !== 'thinking';

    return (
        <div className="flex w-full flex-col gap-10 lg:flex-row lg:items-start lg:gap-16">
            <div className={cx('flex w-full min-w-0 flex-col', active ? 'gap-5 lg:max-w-[760px]' : 'gap-7 lg:w-[540px] lg:shrink-0')}>
                {title}

                <form onSubmit={onSubmit} aria-label={s.inputLabel} className="w-full">
                    <div
                        className={cx(
                            'flex w-full items-center gap-3 rounded-field-multi border border-line-input bg-surface py-3.5 pl-5 pr-3.5',
                            colorTransition,
                            'focus-within:border-brand focus-within:shadow-focus',
                        )}
                    >
                        <AiTag />
                        <label htmlFor="landing-finder" className="sr-only">
                            {s.inputLabel}
                        </label>
                        <textarea
                            id="landing-finder"
                            ref={inputRef}
                            rows={1}
                            value={text}
                            maxLength={MAX_MESSAGE}
                            onChange={(event) => setText(event.target.value)}
                            onKeyDown={onKeyDown}
                            placeholder={s.placeholder}
                            autoComplete="off"
                            enterKeyHint="send"
                            className="field-sizing-content max-h-40 min-h-[22px] min-w-0 flex-1 resize-none bg-transparent text-body text-ink outline-none placeholder:text-ink-3"
                        />
                        <button
                            type="submit"
                            aria-label={s.send}
                            disabled={!canSend}
                            className={cx(
                                'inline-flex size-11 shrink-0 items-center justify-center self-center rounded-pill',
                                canSend && 'cursor-pointer',
                                colorTransition,
                                focusRing,
                                // Thinking greys the button (H3a); an empty box keeps the Figma idle look but does nothing.
                                state.status === 'thinking' ? 'cursor-progress bg-muted text-ink-3' : 'bg-brand-deep text-on-brand',
                                canSend ? 'ui-hover:bg-ink' : 'disabled:cursor-not-allowed',
                            )}
                        >
                            <ArrowRight aria-hidden="true" size={20} />
                        </button>
                    </div>
                </form>

                {active ? null : (
                    <>
                        <ul aria-label={s.chipsLabel} className="m-0 flex list-none flex-wrap gap-2 p-0">
                            {s.chips.map((chip) => (
                                <li key={chip}>
                                    <button
                                        type="button"
                                        onClick={() => pickChip(chip)}
                                        className={cx(
                                            'inline-flex min-h-9 cursor-pointer items-center rounded-pill border border-line bg-surface px-4 text-body font-medium text-ink-2 max-sm:min-h-11',
                                            colorTransition,
                                            focusRing,
                                            'ui-hover:border-line-strong ui-hover:text-ink',
                                        )}
                                    >
                                        {chip}
                                    </button>
                                </li>
                            ))}
                        </ul>
                        <Link href="/register" className={cx(buttonClasses({ variant: 'primary', size: 'lg', pill: true }), 'self-start')}>
                            {landingStrings.hero.startFree}
                        </Link>
                    </>
                )}

                {panel}
                <p role="status" aria-live="polite" className="sr-only">
                    {announcement}
                </p>
            </div>

            {active ? null : <div className="w-full min-w-0 lg:flex-1">{preview}</div>}
        </div>
    );
}

function Suggestions({ items, total, query }) {
    return (
        <div className="overflow-hidden rounded-control border border-line bg-surface shadow-elev-md">
            <ul aria-label={s.suggestionsLabel} className="m-0 list-none p-0">
                {items.map((course) => (
                    <li key={course.id} className="border-b border-line">
                        <Link
                            href={`/courses/${course.id}`}
                            className={cx('flex items-center gap-3.5 px-4 py-3', colorTransition, 'outline-none ui-hover:bg-hover ui-focus-visible:bg-hover ui-focus-visible:outline-2 ui-focus-visible:-outline-offset-2 ui-focus-visible:outline-focus')}
                        >
                            <Cover src={course.coverUrl} sizes="80px" className="h-[45px] w-20 shrink-0 rounded-tag" />
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className="truncate text-body font-semibold text-ink">{course.title}</span>
                                {formatMinutes(course.estimatedMinutes) ? <span className="text-caption text-ink-2">{formatMinutes(course.estimatedMinutes)}</span> : null}
                            </span>
                            {course.free ? <span className="shrink-0 rounded-pill bg-brand-soft px-2.5 py-[3px] text-caption font-medium text-brand-strong">{s.free}</span> : null}
                        </Link>
                    </li>
                ))}
            </ul>
            <div className="bg-subtle px-4 py-3.5">
                <ArrowLink href={searchHref(query)}>{s.seeAllResults(total)}</ArrowLink>
            </div>
        </div>
    );
}

function ThinkingPanel() {
    return (
        <div aria-busy="true" className="flex flex-col gap-5 rounded-control border border-line bg-surface p-6">
            <p className="m-0 text-body-sm font-medium text-ink-2">{s.thinking}</p>
            <div className="flex flex-col gap-3">
                <Skeleton height={12} rounded="rounded-pill" />
                <Skeleton height={12} width="90%" rounded="rounded-pill" />
                <Skeleton height={12} width="59%" rounded="rounded-pill" />
            </div>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                {[0, 1, 2].map((i) => (
                    <Skeleton key={i} height={167} rounded="rounded-control-sm" className={i > 0 ? 'max-sm:hidden' : undefined} />
                ))}
            </div>
        </div>
    );
}

function ResultCourse({ course, index, count }) {
    const duration = formatMinutes(course.estimatedMinutes);
    return (
        <li className="flex min-w-0 flex-col gap-3">
            <DotRow index={index} count={count} className="hidden sm:block" />
            <Link
                href={`/courses/${course.id}`}
                className={cx('group flex flex-1 flex-col overflow-hidden rounded-control-sm border border-line bg-surface', colorTransition, focusRing, 'ui-hover:border-line-strong')}
            >
                <Cover src={course.coverUrl} sizes="(max-width: 640px) 100vw, 240px" className="h-24 w-full shrink-0" />
                <span className="flex flex-col gap-1.5 p-3">
                    <span className="line-clamp-2 min-h-11 text-body font-medium text-ink group-hover:text-brand-strong">
                        <span className="sr-only">{`${index + 1}. `}</span>
                        {course.title}
                    </span>
                    {duration ? (
                        <span className="inline-flex items-center gap-1.5 text-caption text-ink-2">
                            <Clock aria-hidden="true" size={14} />
                            {duration}
                        </span>
                    ) : null}
                </span>
            </Link>
        </li>
    );
}

function ResultPanel({ result, message }) {
    const courses = result?.courses.slice(0, 3) || [];
    const paths = result?.paths.slice(0, 2) || [];
    const total = courses.reduce((sum, c) => sum + (Number(c.estimatedMinutes) || 0), 0);
    const empty = courses.length === 0 && paths.length === 0;
    return (
        <div className="flex flex-col gap-5 rounded-control border border-line bg-surface px-6 pb-5 pt-6 shadow-elev-md max-sm:px-4">
            <div className="flex items-start gap-2.5">
                <AiTag className="mt-[3px]" />
                {/* Model text: rendered as a plain string, never as HTML. */}
                <p className="m-0 min-w-0 flex-1 whitespace-pre-line break-words text-body-lg text-ink">{result?.reply || (empty ? s.noMatch : '')}</p>
            </div>

            {courses.length ? (
                <ol className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-3">
                    {courses.map((course, index) => (
                        <ResultCourse key={course.id} course={course} index={index} count={courses.length} />
                    ))}
                </ol>
            ) : null}

            {paths.length ? (
                <div className="flex flex-col gap-2">
                    <h2 className="m-0 text-body-sm font-medium text-ink-2">{s.recommendedPaths}</h2>
                    <ul className="m-0 flex list-none flex-col gap-2 p-0">
                        {paths.map((path) => (
                            <li key={path.id}>
                                <Link
                                    href={`/paths/${path.id}`}
                                    className={cx('flex min-h-11 items-center gap-3 rounded-control-sm border border-line px-4 py-2.5', colorTransition, focusRing, 'ui-hover:border-line-strong')}
                                >
                                    <span className="min-w-0 flex-1 truncate text-body font-semibold text-ink">{path.title}</span>
                                    {LEVEL_LABELS[path.level] ? <span className="shrink-0 text-caption text-ink-2">{LEVEL_LABELS[path.level]}</span> : null}
                                    <ArrowRight aria-hidden="true" size={16} className="shrink-0 text-brand-strong" />
                                </Link>
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}

            <div className="flex flex-wrap items-center gap-x-4 gap-y-3">
                <div className="min-w-0 flex-1">
                    <ArrowLink href={searchHref(message)}>{empty ? s.normalSearch : s.relatedCourses}</ArrowLink>
                </div>
                {courses.length ? <p className="m-0 text-body text-ink-2 tabular-nums">{s.total(courses.length, formatMinutes(total))}</p> : null}
                {paths.length ? (
                    <Link href={`/paths/${paths[0].id}`} className={buttonClasses({ variant: 'primary', size: 'lg', pill: true })}>
                        {s.startPath}
                    </Link>
                ) : null}
            </div>

            <p className="m-0 border-t border-line pt-3.5 text-caption text-ink-3">{s.disclaimer}</p>
        </div>
    );
}

function ErrorPanel({ error, message, onRetry }) {
    const canRetry = error?.kind === 'failed';
    return (
        <div className="flex flex-col gap-4 rounded-control border border-line bg-surface p-6 max-sm:p-4">
            <div className="flex items-center gap-3 rounded-control-sm border border-danger-line bg-danger-soft px-4 py-3">
                <CircleAlert aria-hidden="true" size={20} className="shrink-0 text-danger" />
                <p className="m-0 min-w-0 flex-1 text-body font-medium text-ink">{errorText(error)}</p>
            </div>
            <div className="flex flex-wrap gap-3">
                {canRetry ? (
                    <button type="button" onClick={onRetry} className={buttonClasses({ variant: 'primary', size: 'lg', pill: true })}>
                        {s.retry}
                    </button>
                ) : null}
                <Link href={searchHref(message)} className={cx(buttonClasses({ variant: 'secondary', size: 'lg', pill: true }), 'border-line shadow-none')}>
                    {s.normalSearch}
                </Link>
            </div>
        </div>
    );
}
