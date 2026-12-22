'use client';

import { useEffect, useRef, useState } from 'react';
import { CircleAlert, LoaderCircle, Play, RotateCcw, SendHorizontal, TriangleAlert } from 'lucide-react';
import { Button, Markdown, cx } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { MAX_QUESTION, SUGGESTIONS } from './chat';
import { formatTime } from './time';
import { s } from './strings';

function prefersReducedMotion() {
    try {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
        return false;
    }
}

/** Learner/TimeLink (183:551): a time the answer cites; click seeks (no-skip applies). */
function TimeLink({ seconds, onSeek }) {
    const time = formatTime(seconds);
    return (
        <button
            type="button"
            onClick={() => onSeek(seconds)}
            aria-label={s.seekTo(time)}
            className={cx(
                'relative inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-pill bg-brand-soft py-0.5 pl-1.5 pr-2 text-brand-strong ui-hover:bg-brand-tint',
                colorTransition,
                focusRing,
            )}
        >
            <Play aria-hidden="true" size={12} />
            <span className="font-code text-caption font-medium tabular-nums">{time}</span>
        </button>
    );
}

/** B4.2 / rate limit / other errors: icon + text + "ถามอีกครั้ง" (never colour alone). */
function Notice({ notice, onRetry }) {
    const warning = notice.kind === 'rateLimited';
    const Icon = warning ? TriangleAlert : CircleAlert;
    let text = s.aiUnavailable;
    if (notice.kind === 'rateLimited') text = notice.message || s.aiRateLimited;
    if (notice.kind === 'error') text = notice.message || s.aiError;
    const waiting = warning && !notice.cooled;
    return (
        <div
            role="alert"
            className={cx(
                'flex w-full items-start gap-2.5 rounded-control border px-3.5 py-3',
                warning ? 'border-warn bg-warn-soft' : 'border-danger-line bg-danger-soft',
            )}
        >
            <Icon aria-hidden="true" size={20} className={cx('mt-px shrink-0', warning ? 'text-warn-icon' : 'text-danger')} />
            <div className="flex min-w-0 flex-1 flex-col items-start gap-2.5">
                <p className="m-0 text-body text-ink">{text}</p>
                <Button variant="secondary" size="lg" pill leadingIcon={RotateCcw} disabled={waiting} onClick={onRetry}>
                    {s.aiAskAgain}
                </Button>
            </div>
        </div>
    );
}

/**
 * แท็บถาม AI (B4.1 184:2823, B4.2 199:2015): messages, suggested questions,
 * composer and the "คำตอบจาก AI อาจคลาดเคลื่อน" footnote. User bubbles are
 * blue and right-aligned; answers are rendered by the safe Markdown component.
 */
export default function AiPanel({ chat, onSeek }) {
    const [draft, setDraft] = useState('');
    const listRef = useRef(null);
    const thinking = chat.status === 'thinking';
    const blocked = thinking || (chat.status === 'rateLimited' && !chat.notice?.cooled);
    const asked = new Set(chat.messages.filter((m) => m.role === 'user').map((m) => m.text));
    const suggestions = SUGGESTIONS.filter((text) => !asked.has(text));

    // Keep the newest message in view.
    const count = chat.messages.length;
    useEffect(() => {
        const node = listRef.current;
        if (!node || node.scrollHeight <= node.clientHeight) return;
        node.scrollTo({ top: node.scrollHeight, behavior: prefersReducedMotion() ? 'auto' : 'smooth' });
    }, [count, chat.status]);

    const submit = (event) => {
        event.preventDefault();
        const text = draft.trim();
        if (!text || blocked) return;
        chat.send(text);
        setDraft('');
    };

    return (
        <div className="-m-4 flex h-[calc(100%+2rem)] min-h-[480px] flex-col">
            <div
                ref={listRef}
                role="log"
                aria-label={s.aiMessages}
                aria-live="polite"
                aria-busy={thinking || undefined}
                className="flex min-h-0 flex-1 flex-col gap-3 overflow-y-auto px-4 pb-2 pt-4"
            >
                {chat.messages.map((message) =>
                    message.role === 'user' ? (
                        <div key={message.id} className="flex justify-end">
                            <p className="m-0 max-w-[85%] whitespace-pre-wrap break-words rounded-control bg-brand px-3.5 py-2.5 text-body text-on-brand">
                                <span className="sr-only">{s.aiYou}</span>
                                {message.text}
                            </p>
                        </div>
                    ) : (
                        <div key={message.id} className="flex flex-col items-start gap-3">
                            <div className="w-full rounded-control bg-subtle px-3.5 py-2.5">
                                <span className="sr-only">{s.aiAnswer}</span>
                                <Markdown source={message.text} className="gap-2 text-ink!" />
                            </div>
                            {message.times?.length ? (
                                <div className="flex flex-wrap gap-2">
                                    {message.times.map((seconds) => (
                                        <TimeLink key={seconds} seconds={seconds} onSeek={onSeek} />
                                    ))}
                                </div>
                            ) : null}
                        </div>
                    ),
                )}
                {thinking ? (
                    <div className="flex w-full items-center gap-2 rounded-control bg-subtle px-3.5 py-2.5 text-body text-ink-2">
                        <LoaderCircle aria-hidden="true" size={16} className="shrink-0 animate-spin motion-reduce:animate-none" />
                        {s.aiThinking}
                    </div>
                ) : null}
                {chat.notice ? <Notice notice={chat.notice} onRetry={chat.retry} /> : null}
            </div>

            {suggestions.length ? (
                <div role="group" aria-label={s.aiSuggestions} className="flex shrink-0 flex-wrap gap-2 px-4 py-2">
                    {suggestions.map((text) => (
                        <button
                            key={text}
                            type="button"
                            disabled={blocked || undefined}
                            onClick={() => chat.send(text)}
                            className={cx(
                                'relative cursor-pointer rounded-pill border border-brand-line bg-surface px-3 py-1.5 text-body-sm font-medium text-brand-strong ui-hover:bg-brand-soft disabled:cursor-not-allowed disabled:opacity-40',
                                colorTransition,
                                focusRing,
                            )}
                        >
                            {text}
                        </button>
                    ))}
                </div>
            ) : null}

            <form onSubmit={submit} className="flex shrink-0 flex-col items-center gap-2 px-4 pb-3 pt-2">
                <label htmlFor="ai-question" className="sr-only">{s.aiInput}</label>
                <div
                    className={cx(
                        'flex h-11 w-full items-center gap-2 rounded-pill border border-line-input bg-surface py-1 pl-4 pr-1',
                        colorTransition,
                        'focus-within:border-brand focus-within:ring-1 focus-within:ring-brand',
                    )}
                >
                    <input
                        id="ai-question"
                        type="text"
                        value={draft}
                        maxLength={MAX_QUESTION}
                        placeholder={s.aiInput}
                        autoComplete="off"
                        onChange={(event) => setDraft(event.target.value)}
                        className="min-w-0 flex-1 bg-transparent text-body text-ink outline-none placeholder:text-ink-3"
                    />
                    <button
                        type="submit"
                        aria-label={s.aiSend}
                        disabled={!draft.trim() || blocked || undefined}
                        className={cx(
                            'relative inline-flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-pill bg-brand text-on-brand ui-hover:bg-brand-strong disabled:cursor-not-allowed disabled:opacity-40',
                            colorTransition,
                            focusRing,
                        )}
                    >
                        <SendHorizontal aria-hidden="true" size={18} />
                    </button>
                </div>
                <p className="m-0 text-caption text-ink-3">{s.aiFootnote}</p>
            </form>
        </div>
    );
}
