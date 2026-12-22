'use client';

import { forwardRef, useId, useState } from 'react';
import { CirclePlay, Film, Plus, Video, X } from 'lucide-react';
import { Badge, StatusPill } from '@/components/ui';
import { cx, focusRing } from '@/components/ui/cx';
import { thumbnailOf } from './model';
import { m } from './strings';

/**
 * 16:9 thumbnail (Figma 72×40 in lists). Real image only: the stored path or
 * YouTube's own still; an MP4 without one gets a neutral film tile, never a
 * stock picture (ui-design-rules §10).
 */
export function MediaThumb({ item, width = 72, fluid = false, className }) {
    const src = thumbnailOf(item);
    const [broken, setBroken] = useState(false);
    const height = Math.round((width * 9) / 16);
    return (
        <span
            aria-hidden="true"
            style={fluid ? undefined : { width, height }}
            className={cx(fluid && 'aspect-video w-full', 'relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-control border border-line-subtle bg-muted text-ink-3', className)}
        >
            {src && !broken ? (
                <img src={src} alt="" loading="lazy" decoding="async" referrerPolicy="no-referrer" onError={() => setBroken(true)} className="h-full w-full object-cover" />
            ) : (
                <Film size={Math.max(16, Math.round(width / 4))} strokeWidth={1.75} />
            )}
        </span>
    );
}

/** YouTube / MP4 tag (Figma "Tag" with a play / camera icon). */
export function TypeTag({ type }) {
    const isYoutube = String(type).toUpperCase() === 'YOUTUBE';
    return (
        <Badge icon={isYoutube ? CirclePlay : Video} className="whitespace-nowrap">
            {isYoutube ? m.youtube : m.mp4}
        </Badge>
    );
}

const TRANSCRIPT_TONES = { DONE: 'success', PROCESSING: 'info', QUEUED: 'info', FAILED: 'danger', NONE: 'neutral' };

export function TranscriptPill({ status }) {
    const key = TRANSCRIPT_TONES[status] ? status : 'NONE';
    return <StatusPill tone={TRANSCRIPT_TONES[key]}>{m.trStatus[key]}</StatusPill>;
}

/**
 * Two-option segmented control (Figma "ประเภทสื่อ", "การกรอวิดีโอ"): a radio
 * group, so arrow keys move between options and the choice is announced.
 */
export function Segmented({ label, value, onChange, options, disabled = false, required = false, id }) {
    const auto = useId();
    const name = id || `seg-${auto}`;
    const labelId = `${name}-label`;
    return (
        <div className="flex min-w-0 flex-col gap-1.5">
            {label ? (
                <span id={labelId} className="text-body-sm font-medium text-ink">
                    {label}
                    {required ? (
                        <span aria-hidden="true" className="ml-0.5 text-danger-ink">
                            *
                        </span>
                    ) : null}
                </span>
            ) : null}
            <div role="radiogroup" aria-labelledby={label ? labelId : undefined} className="grid auto-cols-fr grid-flow-col gap-1 rounded-control bg-muted p-1">
                {options.map((option) => {
                    const checked = option.value === value;
                    return (
                        <label
                            key={option.value}
                            className={cx(
                                'relative flex min-h-9 cursor-pointer items-center justify-center rounded-[8px] px-3 py-1.5 text-center text-body-sm transition-colors',
                                checked ? 'bg-surface font-medium text-ink shadow-elev-xs' : 'text-ink-2 ui-hover:text-ink',
                                (disabled || option.disabled) && 'cursor-not-allowed opacity-60',
                                'has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-brand',
                            )}
                        >
                            <input
                                type="radio"
                                name={name}
                                value={option.value}
                                checked={checked}
                                disabled={disabled || option.disabled}
                                onChange={() => onChange(option.value)}
                                className="sr-only"
                            />
                            {option.label}
                        </label>
                    );
                })}
            </div>
        </div>
    );
}

/** Chip input for tags (Figma "แท็ก"): the เพิ่มแท็ก button, Enter, comma or leaving the box adds; × or Backspace removes. */
export function TagInput({ id, value, onChange, placeholder, max = 20, maxLength = 40, invalid }) {
    const [draft, setDraft] = useState('');
    const add = (raw) => {
        const tag = String(raw || '').trim().slice(0, maxLength);
        if (!tag || value.includes(tag) || value.length >= max) return;
        onChange([...value, tag]);
    };
    return (
        <div
            className={cx(
                'flex min-h-10 flex-wrap items-center gap-1.5 rounded-field-multi border bg-surface px-3 py-1.5 focus-within:border-brand focus-within:ring-1 focus-within:ring-brand',
                invalid ? 'border-danger-line ring-1 ring-danger-line' : 'border-line-input',
            )}
        >
            {value.map((tag) => (
                <span key={tag} className="inline-flex max-w-full items-center gap-1 rounded-[6px] border border-line bg-subtle py-0.5 pl-2 pr-1 text-caption font-medium text-ink">
                    <span className="min-w-0 truncate">{tag}</span>
                    <button
                        type="button"
                        aria-label={m.tagRemove(tag)}
                        onClick={() => onChange(value.filter((t) => t !== tag))}
                        className={cx('inline-flex size-5 items-center justify-center rounded-[4px] text-ink-3 ui-hover:bg-muted ui-hover:text-ink', focusRing)}
                    >
                        <X aria-hidden="true" size={12} />
                    </button>
                </span>
            ))}
            <input
                id={id}
                value={draft}
                maxLength={maxLength}
                placeholder={value.length ? '' : placeholder}
                aria-label={value.length ? placeholder : undefined}
                onChange={(event) => {
                    const text = event.target.value;
                    if (text.includes(',')) {
                        text.split(',').slice(0, -1).forEach(add);
                        setDraft(text.split(',').pop());
                    } else setDraft(text);
                }}
                onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                        event.preventDefault();
                        add(draft);
                        setDraft('');
                    } else if (event.key === 'Backspace' && !draft && value.length) {
                        onChange(value.slice(0, -1));
                    }
                }}
                onBlur={() => {
                    if (draft.trim()) {
                        add(draft);
                        setDraft('');
                    }
                }}
                className="min-w-[120px] flex-1 border-0 bg-transparent px-1 py-1 text-body text-ink outline-none placeholder:text-ink-3"
            />
            <button
                type="button"
                disabled={!draft.trim() || value.length >= max}
                onClick={() => {
                    add(draft);
                    setDraft('');
                }}
                className={cx(
                    'inline-flex h-7 shrink-0 items-center gap-1 rounded-control-sm px-2 text-body-sm font-medium text-brand-strong ui-hover:bg-brand-soft disabled:cursor-not-allowed disabled:text-ink-disabled disabled:hover:bg-transparent',
                    focusRing,
                )}
            >
                <Plus aria-hidden="true" size={14} />
                {m.tagAdd}
            </button>
        </div>
    );
}

const YT = /^[A-Za-z0-9_-]{11}$/;

/**
 * Staff preview of one item: MP4 through the authorised stream route, YouTube
 * through the privacy-enhanced embed (CSP frame-src allows https:). `startAt`
 * reloads the YouTube frame at that second; the MP4 element is seeked by ref.
 */
export const MediaPreview = forwardRef(function MediaPreview({ item, startAt = 0, title, onTime, className }, ref) {
    const box = cx('aspect-video w-full overflow-hidden rounded-panel border border-line-subtle bg-ink', className);
    if (item?.type === 'MP4' && item.id != null) {
        return (
            <video
                ref={ref}
                className={box}
                src={`/api/media/stream/${encodeURIComponent(item.id)}`}
                controls
                preload="metadata"
                playsInline
                aria-label={title || item.title}
                onTimeUpdate={onTime ? (event) => onTime(event.currentTarget.currentTime) : undefined}
            />
        );
    }
    if (item?.type === 'YOUTUBE' && YT.test(String(item.youtubeId || ''))) {
        const q = new URLSearchParams({ rel: '0', playsinline: '1', modestbranding: '1' });
        if (startAt > 0) {
            q.set('start', String(Math.floor(startAt)));
            q.set('autoplay', '1');
        }
        return (
            <iframe
                key={startAt}
                className={box}
                src={`https://www.youtube-nocookie.com/embed/${item.youtubeId}?${q}`}
                title={title || item.title}
                allow="encrypted-media; picture-in-picture; autoplay"
                referrerPolicy="strict-origin-when-cross-origin"
                allowFullScreen
            />
        );
    }
    return (
        <div className={cx(box, 'flex items-center justify-center bg-muted text-ink-3')}>
            <Film aria-hidden="true" size={32} strokeWidth={1.5} />
        </div>
    );
});
