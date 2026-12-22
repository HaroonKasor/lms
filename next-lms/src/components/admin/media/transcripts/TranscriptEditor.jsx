'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronUp, Plus, Search, X } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, Button, ErrorState, Input, ProgressBar, Skeleton, Textarea, buttonClasses, useToast } from '@/components/ui';
import { cx, focusRing } from '@/components/ui/cx';
import { FormCard } from '@/components/admin/common/FormCard';
import UnsavedChangesGuard from '@/components/admin/common/UnsavedChangesGuard';
import { MEDIA_ROUTES, getTranscript, saveTranscript } from '../api';
import { MediaPreview } from '../common';
import { formatDuration, formatTimestamp, mediaErrorText, parseTimestamp, replaceAll, replaceNext, segmentsToRows, validateSegmentRows } from '../model';
import { m } from '../strings';

const rowId = (key, field) => `tr-${key}-${field}`;
let keySeq = 0;
const newKey = () => {
    keySeq += 1;
    return `n${keySeq}`;
};

/** Every match as { row, at } (literal, case-sensitive) for the find bar. */
export function findMatches(rows, find) {
    if (!find) return [];
    const out = [];
    rows.forEach((row, index) => {
        let at = row.text.indexOf(find);
        while (at !== -1) {
            out.push({ row: index, at });
            at = row.text.indexOf(find, at + find.length);
        }
    });
    return out;
}

/** New line after the last one: starts where it ended, lasts 5 s. */
export function nextRow(rows) {
    const last = rows[rows.length - 1];
    const start = last ? (parseTimestamp(last.end) ?? 0) : 0;
    return {
        key: newKey(),
        start: formatTimestamp(start),
        end: formatTimestamp(start + 5),
        text: '',
    };
}

/** Text with every literal hit of `find` marked (Figma: orange underline); the current hit is filled. */
function Marked({ text, find, currentAt }) {
    if (!find || !text.includes(find)) return text;
    const parts = [];
    let from = 0;
    let at = text.indexOf(find);
    while (at !== -1) {
        if (at > from) parts.push(text.slice(from, at));
        parts.push(
            <mark key={at} className={cx('rounded-[3px] bg-transparent text-warn-ink underline decoration-warn underline-offset-2', at === currentAt && 'bg-warn-soft')}>
                {text.slice(at, at + find.length)}
            </mark>,
        );
        from = at + find.length;
        at = text.indexOf(find, from);
    }
    if (from < text.length) parts.push(text.slice(from));
    return parts;
}

function TimeInput({ id, label, value, error, onChange }) {
    return (
        <div className="w-[92px] shrink-0">
            <Input
                id={id}
                aria-label={label}
                invalid={Boolean(error)}
                inputMode="decimal"
                maxLength={10}
                value={value}
                onChange={(event) => onChange(event.target.value.replace(/[^\d:.]/g, ''))}
                className="font-mono text-body-sm tabular-nums"
            />
        </div>
    );
}

/**
 * Transcript editor (Figma MC3 265:5984). Lines carry start / end times and
 * text; people edit, retime, add and remove lines, search and replace, then
 * save through PUT /transcripts/[id]. Checks mirror the API's
 * validateSegments: start < end, a line never starts before the previous
 * one ends, text 1–500 characters.
 */
export default function TranscriptEditor({ user, transcriptId }) {
    const router = useRouter();
    const toast = useToast();
    const [load, setLoad] = useState({
        status: 'loading',
        row: null,
        error: null,
    });
    const [rows, setRows] = useState([]);
    const [saved, setSaved] = useState('[]');
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const [find, setFind] = useState('');
    const [replacement, setReplacement] = useState('');
    const [matchIndex, setMatchIndex] = useState(0);
    const [now, setNow] = useState(0);
    const [startAt, setStartAt] = useState(0);
    // One line is open for editing at a time (lines with errors stay open too).
    const [editing, setEditing] = useState(null);
    const videoRef = useRef(null);

    const openLine = (key, field = 'text') => {
        setEditing(key);
        setTimeout(() => document.getElementById(rowId(key, field))?.focus(), 30);
    };
    const closeLine = (key) => {
        setEditing((prev) => (prev === key ? null : prev));
        setTimeout(() => document.getElementById(rowId(key, 'open'))?.focus(), 30);
    };

    const apply = useCallback((res) => {
        if (res.ok && res.data?.id != null) {
            const next = segmentsToRows(Array.isArray(res.data.segments) ? res.data.segments : []);
            setRows(next);
            setSaved(JSON.stringify(next.map(({ start, end, text }) => ({ start, end, text }))));
            setLoad({ status: 'ready', row: res.data, error: null });
        } else setLoad({ status: 'error', row: null, error: res.error });
    }, []);
    const fetchRow = useCallback(() => getTranscript(transcriptId).then(apply), [transcriptId, apply]);
    const reload = useCallback(() => {
        setLoad({ status: 'loading', row: null, error: null });
        fetchRow();
    }, [fetchRow]);
    useEffect(() => {
        fetchRow();
    }, [fetchRow]);

    const matches = useMemo(() => findMatches(rows, find), [rows, find]);
    const current = matches.length ? matches[Math.min(matchIndex, matches.length - 1)] : null;

    useEffect(() => {
        if (!current) return;
        const el = document.getElementById(rowId(rows[current.row]?.key, 'line'));
        el?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, [current, rows]);

    const setField = (index, field, value) => {
        setRows((prev) => prev.map((row, i) => (i === index ? { ...row, [field]: value } : row)));
        setErrors((prev) => {
            if (!prev[index]?.[field]) return prev;
            const next = { ...prev, [index]: { ...prev[index] } };
            delete next[index][field];
            return next;
        });
    };

    const seek = (seconds) => {
        if (seconds === null) return;
        if (videoRef.current) {
            videoRef.current.currentTime = seconds;
            videoRef.current.play?.().catch(() => {});
        } else setStartAt(seconds);
        setNow(seconds);
    };

    const removeRow = (index) => {
        setRows((prev) => prev.filter((_, i) => i !== index));
        setErrors({});
        setEditing(null);
    };

    const addRow = () => {
        const row = nextRow(rows);
        setRows((prev) => [...prev, row]);
        openLine(row.key);
    };

    const replaceOne = () => {
        if (!current) return;
        const result = replaceNext(rows, find, replacement, current.row);
        if (!result) return;
        setRows(result.rows);
        toast.success(m.edReplaced(1));
    };
    const replaceEvery = () => {
        const count = matches.length;
        if (!count) return;
        setRows(replaceAll(rows, find, replacement));
        setMatchIndex(0);
        toast.success(m.edReplaced(count));
    };

    async function onSave() {
        if (busy) return;
        const { errors: errs, segments } = validateSegmentRows(rows);
        if (Object.keys(errs).length) {
            setErrors(errs);
            const count = Object.values(errs).reduce((n, e) => n + Object.keys(e).length, 0);
            toast.error(m.toastFix(count));
            const firstIndex = Number(Object.keys(errs)[0]);
            const field = ['start', 'end', 'text'].find((f) => errs[firstIndex][f]);
            setEditing(rows[firstIndex].key);
            setTimeout(() => {
                const el = document.getElementById(rowId(rows[firstIndex].key, field));
                el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
                el?.focus({ preventScroll: true });
            }, 30);
            return;
        }
        setBusy(true);
        const res = await saveTranscript(transcriptId, segments);
        setBusy(false);
        if (!res.ok) {
            toast.error(mediaErrorText(res));
            return;
        }
        setSaved(JSON.stringify(rows.map(({ start, end, text }) => ({ start, end, text }))));
        toast.success(m.edSaved);
        router.push(MEDIA_ROUTES.transcripts);
    }

    const item = load.row?.mediaItem;
    const shell = {
        user,
        activeHref: MEDIA_ROUTES.transcripts,
        title: item?.title || m.trEdit,
        breadcrumb: <Breadcrumb items={[{ label: m.breadcrumbTranscripts, href: MEDIA_ROUTES.transcripts }]} />,
    };

    if (load.status === 'loading') {
        return (
            <AdminShell {...shell}>
                <div aria-busy="true" className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
                    <Skeleton height={320} className="w-full" rounded="rounded-card" />
                    <Skeleton height={520} className="w-full" rounded="rounded-card" />
                </div>
            </AdminShell>
        );
    }
    if (load.status === 'error') {
        const final = load.error?.code === 'NOT_FOUND' || load.error?.code === 'FORBIDDEN';
        return (
            <AdminShell {...shell}>
                <div className="rounded-card border border-line bg-surface">
                    <ErrorState title={m.edLoadError} message={m.code[load.error?.code] || load.error?.message} onRetry={final ? undefined : reload} />
                    {final ? (
                        <div className="flex justify-center pb-8">
                            <Link href={MEDIA_ROUTES.transcripts} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                                {m.breadcrumbTranscripts}
                            </Link>
                        </div>
                    ) : null}
                </div>
            </AdminShell>
        );
    }

    const processing = load.row.status === 'PROCESSING';
    const dirty = JSON.stringify(rows.map(({ start, end, text }) => ({ start, end, text }))) !== saved;
    const duration = Number(item?.durationSec) || 0;
    // Only the MP4 player reports its time; the YouTube frame does not (no player API here).
    const activeIndex =
        item?.type !== 'MP4'
            ? -1
            : rows.findIndex((row) => {
                  const a = parseTimestamp(row.start);
                  const b = parseTimestamp(row.end);
                  return a !== null && b !== null && now >= a && now < b;
              });
    const iconBtn = cx('inline-flex size-9 shrink-0 items-center justify-center rounded-control text-ink-2 ui-hover:bg-muted ui-hover:text-ink disabled:cursor-not-allowed disabled:opacity-40', focusRing);

    return (
        <AdminShell
            {...shell}
            actions={
                <>
                    <Link href={MEDIA_ROUTES.transcripts} className={buttonClasses({ variant: 'secondary' })}>
                        {m.cancel}
                    </Link>
                    <Button onClick={onSave} loading={busy} disabled={processing}>
                        {m.save}
                    </Button>
                </>
            }
        >
            <UnsavedChangesGuard when={dirty && !busy} />
            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
                <FormCard title={m.edVideo} className="lg:sticky lg:top-24">
                    <MediaPreview ref={videoRef} item={item} startAt={startAt} title={item?.title} onTime={setNow} />
                    {duration && item?.type === 'MP4' ? (
                        <div className="flex flex-col gap-1.5">
                            <ProgressBar value={Math.min(now, duration)} max={duration} label={m.edNow} />
                            <div className="flex justify-between font-mono text-body-sm tabular-nums text-ink-2">
                                <span>{formatDuration(now)}</span>
                                <span>{formatDuration(duration)}</span>
                            </div>
                        </div>
                    ) : null}
                </FormCard>

                <FormCard title={m.edText} bodyClassName="gap-3">
                    {processing ? <p className="m-0 rounded-panel border border-info-soft bg-info-soft p-3 text-body-sm text-info-ink">{m.edProcessing}</p> : null}
                    <div className="flex flex-col gap-2 border-b border-line-subtle pb-4 xl:flex-row xl:items-center">
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 xl:flex-1">
                            <Input
                                type="search"
                                leadingIcon={Search}
                                aria-label={m.edFind}
                                placeholder={m.edFind}
                                value={find}
                                maxLength={100}
                                onChange={(e) => {
                                    setFind(e.target.value);
                                    setMatchIndex(0);
                                }}
                            />
                            <Input aria-label={m.edReplaceWith} placeholder={m.edReplaceWith} value={replacement} maxLength={100} onChange={(e) => setReplacement(e.target.value)} />
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <Button size="sm" variant="secondary" disabled={!current} onClick={replaceOne}>
                                {m.edReplace}
                            </Button>
                            <Button size="sm" variant="secondary" disabled={!matches.length} onClick={replaceEvery}>
                                {m.edReplaceAll}
                            </Button>
                            <span className="min-w-[56px] text-body-sm tabular-nums text-ink-2" aria-live="polite">
                                {find ? (matches.length ? m.edMatchOf(Math.min(matchIndex, matches.length - 1) + 1, matches.length) : m.edNoMatch) : ''}
                            </span>
                            <button type="button" className={iconBtn} aria-label={m.edPrev} disabled={matches.length < 2} onClick={() => setMatchIndex((i) => (i - 1 + matches.length) % matches.length)}>
                                <ChevronUp aria-hidden="true" size={18} />
                            </button>
                            <button type="button" className={iconBtn} aria-label={m.edNext} disabled={matches.length < 2} onClick={() => setMatchIndex((i) => (i + 1) % matches.length)}>
                                <ChevronDown aria-hidden="true" size={18} />
                            </button>
                        </div>
                    </div>

                    {rows.length === 0 ? <p className="m-0 py-6 text-center text-body text-ink-2">{m.edEmpty}</p> : null}
                    <ol className="m-0 flex list-none flex-col gap-1 p-0">
                        {rows.map((row, index) => {
                            const e = errors[index] || {};
                            const hasError = Object.keys(e).length > 0;
                            const open = editing === row.key || hasError;
                            const isMatch = current?.row === index;
                            const start = parseTimestamp(row.start);
                            const chip = (
                                <button
                                    type="button"
                                    onClick={() => seek(start)}
                                    disabled={start === null}
                                    aria-label={m.edSeek(row.start)}
                                    className={cx(
                                        'inline-flex h-7 min-w-[60px] shrink-0 items-center justify-center rounded-[8px] bg-brand-soft px-2 font-mono text-caption font-semibold text-brand-strong tabular-nums ui-hover:bg-brand-tint disabled:opacity-60',
                                        focusRing,
                                    )}
                                >
                                    {start === null ? '--:--' : formatDuration(start)}
                                </button>
                            );
                            return (
                                <li
                                    key={row.key}
                                    id={rowId(row.key, 'line')}
                                    aria-label={m.edLine(index + 1)}
                                    className={cx(
                                        'rounded-panel border',
                                        hasError ? 'border-danger-line bg-danger-soft/40' : open || isMatch || index === activeIndex ? 'border-brand-line bg-brand-soft/60' : 'border-transparent',
                                    )}
                                    onKeyDown={
                                        open && !hasError
                                            ? (event) => {
                                                  if (event.key === 'Escape') {
                                                      event.stopPropagation();
                                                      closeLine(row.key);
                                                  }
                                              }
                                            : undefined
                                    }
                                >
                                    {open ? (
                                        <div className="flex flex-col gap-2 p-2.5">
                                            <div className="flex flex-wrap items-center gap-1.5">
                                                {chip}
                                                <TimeInput id={rowId(row.key, 'start')} label={`${m.edStart} ${m.edLine(index + 1)}`} value={row.start} error={e.start} onChange={(v) => setField(index, 'start', v)} />
                                                <span aria-hidden="true" className="text-ink-3">
                                                    –
                                                </span>
                                                <TimeInput id={rowId(row.key, 'end')} label={`${m.edEnd} ${m.edLine(index + 1)}`} value={row.end} error={e.end} onChange={(v) => setField(index, 'end', v)} />
                                                <span className="ml-auto flex items-center gap-1">
                                                    {!hasError ? (
                                                        <Button size="sm" variant="secondary" onClick={() => closeLine(row.key)}>
                                                            {m.edDone}
                                                        </Button>
                                                    ) : null}
                                                    <button type="button" className={iconBtn} aria-label={m.edRemove(index + 1)} onClick={() => removeRow(index)}>
                                                        <X aria-hidden="true" size={18} />
                                                    </button>
                                                </span>
                                            </div>
                                            <Textarea
                                                id={rowId(row.key, 'text')}
                                                aria-label={m.edLine(index + 1)}
                                                invalid={Boolean(e.text)}
                                                rows={2}
                                                maxLength={500}
                                                value={row.text}
                                                onChange={(event) => setField(index, 'text', event.target.value)}
                                            />
                                            {hasError ? (
                                                <p role="alert" className="m-0 text-body-sm text-danger-ink">
                                                    {[e.start, e.end, e.text].filter(Boolean).join(' · ')}
                                                </p>
                                            ) : null}
                                        </div>
                                    ) : (
                                        <div className="flex items-start gap-3 px-2.5 py-2">
                                            {chip}
                                            <button
                                                type="button"
                                                id={rowId(row.key, 'open')}
                                                onClick={() => openLine(row.key)}
                                                className={cx('min-w-0 flex-1 rounded-control py-0.5 text-left text-body text-ink [overflow-wrap:anywhere] ui-hover:text-brand-strong', focusRing)}
                                            >
                                                <span className="sr-only">{`${m.edEditLine(index + 1)} `}</span>
                                                {row.text ? <Marked text={row.text} find={find} currentAt={isMatch ? current.at : -1} /> : <span className="text-ink-3">—</span>}
                                            </button>
                                        </div>
                                    )}
                                </li>
                            );
                        })}
                    </ol>
                    <div>
                        <Button size="sm" variant="secondary" leadingIcon={Plus} onClick={addRow} disabled={processing}>
                            {m.edAdd}
                        </Button>
                    </div>
                </FormCard>
            </div>
        </AdminShell>
    );
}
