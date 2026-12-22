'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Pencil, Play, Search, StickyNote, Trash2, X } from 'lucide-react';
import { Button, ConfirmDialog, EmptyState, ErrorState, Field, Textarea, buttonClasses, formatThaiDate, useToast } from '@/components/ui';
import Skeleton from '@/components/ui/Skeleton';
import { cx, colorTransition, focusRing } from '@/components/ui/cx';
import { apiFetch } from '@/lib/client/apiFetch';
import { CONTAINER } from '@/components/catalog/layoutClasses';
import { t } from './strings';

export const PAGE_SIZE = 50;
export const SEARCH_DEBOUNCE_MS = 400;
export const BODY_MAX = 5000;

/** 94 → "01:34", 3725 → "1:02:05". */
export function formatPosition(seconds) {
    const s = Math.max(0, Math.floor(Number(seconds) || 0));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const sec = String(s % 60).padStart(2, '0');
    return h ? `${h}:${String(m).padStart(2, '0')}:${sec}` : `${String(m).padStart(2, '0')}:${sec}`;
}

/** Media courses open the player at the note's second; other courses open the lesson page. */
export function noteHref(note, mediaCourseIds) {
    const id = Number(note.courseId);
    if (!Number.isInteger(id) || id <= 0) return null;
    if (mediaCourseIds.has(id) && note.positionSeconds != null) return `/courses/${id}/play?t=${Math.max(0, Math.floor(Number(note.positionSeconds) || 0))}`;
    return `/courses/${id}/learn`;
}

/** Notes in course groups, in the order the API sorts them (newest first). */
export function groupNotes(items, groups) {
    const counts = new Map((groups || []).map((g) => [Number(g.courseId), Number(g.count) || 0]));
    const map = new Map();
    for (const note of items) {
        const key = Number(note.courseId);
        if (!map.has(key)) map.set(key, { courseId: key, courseTitle: note.courseTitle || '', count: counts.get(key) || 0, notes: [] });
        map.get(key).notes.push(note);
    }
    return [...map.values()].map((g) => ({ ...g, count: Math.max(g.count, g.notes.length) }));
}

/** Searches only with 2–100 characters (the API's own bounds). */
export function searchTerm(raw) {
    const q = String(raw || '').trim().slice(0, 100);
    return q.length >= 2 ? q : '';
}

/** L5.1 / L5.3: my notes grouped by course, search, edit and delete. */
export default function NotesView({ mediaCourseIds: mediaIds = [], fetcher = apiFetch }) {
    const toast = useToast();
    const mediaCourseIds = useMemo(() => new Set(mediaIds.map(Number)), [mediaIds]);
    const [text, setText] = useState('');
    const [q, setQ] = useState('');
    const [state, setState] = useState({ status: 'loading', items: [], groups: [], total: 0, page: 1 });
    const [attempt, setAttempt] = useState(0);
    const [busy, setBusy] = useState(false);
    const [editing, setEditing] = useState(null);
    const [draft, setDraft] = useState('');
    const [removing, setRemoving] = useState(null);

    // Debounced search: nothing is sent per keystroke.
    useEffect(() => {
        const next = searchTerm(text);
        if (next === q) return undefined;
        const timer = setTimeout(() => {
            setState((s) => ({ ...s, status: 'loading' }));
            setQ(next);
        }, SEARCH_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [text, q]);

    useEffect(() => {
        let alive = true;
        const params = new URLSearchParams({ page: '1', pageSize: String(PAGE_SIZE) });
        if (q) params.set('q', q);
        fetcher(`/api/notes?${params}`).then((result) => {
            if (!alive) return;
            if (result.ok) setState({ status: 'ready', items: result.data.items || [], groups: result.data.groups || [], total: Number(result.data.total) || 0, page: 1 });
            else setState((s) => ({ ...s, status: 'error', error: result.error?.message }));
        });
        return () => {
            alive = false;
        };
    }, [fetcher, q, attempt]);

    const reload = () => {
        setState((s) => ({ ...s, status: 'loading' }));
        setAttempt((x) => x + 1);
    };
    const clearSearch = () => {
        setText('');
        if (q) {
            setState((s) => ({ ...s, status: 'loading' }));
            setQ('');
        }
    };

    const loadMore = async () => {
        setBusy(true);
        const params = new URLSearchParams({ page: String(state.page + 1), pageSize: String(PAGE_SIZE) });
        if (q) params.set('q', q);
        const result = await fetcher(`/api/notes?${params}`);
        setBusy(false);
        if (result.ok) setState((s) => ({ ...s, items: [...s.items, ...(result.data.items || [])], page: s.page + 1 }));
        else toast.error(result.error?.message || t.error);
    };

    const startEdit = (note) => {
        setDraft(note.body);
        setEditing(note);
    };

    const saveEdit = async () => {
        const body = draft.trim();
        if (!body) return toast.error(t.bodyRequired);
        if (body.length > BODY_MAX) return toast.error(t.bodyTooLong);
        const result = await fetcher(`/api/notes/${encodeURIComponent(editing.id)}`, { method: 'PATCH', body: { body } });
        if (result.ok && result.data?.item) {
            setState((s) => ({ ...s, items: s.items.map((x) => (x.id === editing.id ? { ...x, ...result.data.item } : x)) }));
            setEditing(null);
            toast.success(t.saved);
            return undefined;
        }
        if (result.status === 404) {
            setState((s) => ({ ...s, items: s.items.filter((x) => x.id !== editing.id), total: Math.max(0, s.total - 1) }));
            setEditing(null);
            toast.error(t.gone);
            return undefined;
        }
        toast.error(result.status >= 500 || !result.status ? t.saveFailed : result.error?.message || t.saveFailed);
        return undefined;
    };

    const confirmRemove = async () => {
        const note = removing;
        const result = await fetcher(`/api/notes/${encodeURIComponent(note.id)}`, { method: 'DELETE' });
        if (result.ok || result.status === 404) {
            setState((s) => ({
                ...s,
                items: s.items.filter((x) => x.id !== note.id),
                total: Math.max(0, s.total - 1),
                groups: s.groups.map((g) => (Number(g.courseId) === Number(note.courseId) ? { ...g, count: Math.max(0, (Number(g.count) || 0) - 1) } : g)),
            }));
            setRemoving(null);
            toast.success(result.ok ? t.removed : t.gone);
            return;
        }
        toast.error(result.status >= 500 || !result.status ? t.removeFailed : result.error?.message || t.removeFailed);
    };

    const grouped = groupNotes(state.items, state.groups);

    return (
        <div className="min-h-[calc(100dvh-68px)] bg-canvas">
            <div className={cx(CONTAINER, 'flex flex-col gap-6 pb-16 pt-6 sm:pb-[88px] sm:pt-10')}>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <h1 className="m-0 text-h2 text-ink">{t.title}</h1>
                    <label className="relative block w-full sm:w-[320px]">
                        <span className="sr-only">{t.search}</span>
                        <Search aria-hidden="true" size={16} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-3" />
                        <input
                            type="search"
                            value={text}
                            maxLength={100}
                            placeholder={t.search}
                            onChange={(event) => setText(event.target.value)}
                            className="h-11 w-full rounded-pill border border-line-input bg-surface pl-10 pr-10 text-body text-ink outline-none placeholder:text-ink-3 focus:border-brand focus:ring-1 focus:ring-brand [&::-webkit-search-cancel-button]:appearance-none"
                        />
                        {text ? (
                            <button
                                type="button"
                                aria-label={t.clearSearch}
                                onClick={clearSearch}
                                className={cx('absolute right-2 top-1/2 inline-flex size-8 -translate-y-1/2 cursor-pointer items-center justify-center rounded-pill text-ink-3', colorTransition, focusRing, 'ui-hover:bg-hover')}
                            >
                                <X aria-hidden="true" size={16} />
                            </button>
                        ) : null}
                    </label>
                </div>

                {state.status === 'loading' ? (
                    <NotesSkeleton />
                ) : state.status === 'error' ? (
                    <ErrorState title={t.error} message={state.error} onRetry={reload} retryLabel={t.retry} />
                ) : state.items.length === 0 ? (
                    q ? (
                        <EmptyState
                            icon={Search}
                            title={t.noMatch(q)}
                            className="rounded-panel border border-line bg-surface py-14"
                            action={
                                <Button variant="secondary" pill onClick={clearSearch}>
                                    {t.clearSearch}
                                </Button>
                            }
                        />
                    ) : (
                        <EmptyState
                            icon={StickyNote}
                            title={t.empty}
                            className="rounded-panel border border-line bg-surface py-14"
                            action={
                                <Link href="/my-courses" className={buttonClasses({ variant: 'primary', size: 'md', pill: true })}>
                                    {t.goLearn}
                                </Link>
                            }
                        />
                    )
                ) : (
                    <>
                        {grouped.map((group) => (
                            <section key={group.courseId} aria-labelledby={`notes-course-${group.courseId}`} className="flex flex-col gap-3">
                                <div className="flex items-center justify-between gap-3">
                                    <h2 id={`notes-course-${group.courseId}`} className="m-0 min-w-0 break-words text-h4 text-ink">
                                        {group.courseTitle}
                                    </h2>
                                    <span className="inline-flex shrink-0 items-center gap-1 rounded-pill bg-muted px-2 py-0.5 text-caption text-ink-2 tabular-nums">
                                        <StickyNote aria-hidden="true" size={12} />
                                        {t.count(group.count)}
                                    </span>
                                </div>
                                <ul className="m-0 list-none overflow-hidden rounded-panel border border-line bg-surface p-0">
                                    {group.notes.map((note) => (
                                        <NoteRow key={note.id} note={note} href={noteHref(note, mediaCourseIds)} onEdit={() => startEdit(note)} onRemove={() => setRemoving(note)} />
                                    ))}
                                </ul>
                            </section>
                        ))}
                        {state.items.length < state.total ? (
                            <Button variant="secondary" pill onClick={loadMore} loading={busy} className="self-center">
                                {t.loadMore}
                            </Button>
                        ) : null}
                    </>
                )}
            </div>

            <ConfirmDialog
                open={Boolean(editing)}
                onCancel={() => setEditing(null)}
                onConfirm={saveEdit}
                title={t.editTitle}
                icon={Pencil}
                confirmLabel={t.save}
            >
                <Field label={t.noteLabel} required>
                    <Textarea rows={5} maxLength={BODY_MAX} value={draft} onChange={(event) => setDraft(event.target.value)} />
                </Field>
            </ConfirmDialog>
            <ConfirmDialog
                open={Boolean(removing)}
                onCancel={() => setRemoving(null)}
                onConfirm={confirmRemove}
                title={t.removeTitle}
                tone="danger"
                confirmLabel={t.removeConfirm}
                details={removing ? [{ label: t.course, value: removing.courseTitle }, { label: t.noteLabel, value: removing.body.length > 120 ? `${removing.body.slice(0, 120)}…` : removing.body }] : []}
                warning={t.removeWarning}
            />
        </div>
    );
}

function NoteRow({ note, href, onEdit, onRemove }) {
    const position = note.positionSeconds != null ? formatPosition(note.positionSeconds) : null;
    const chip = [position, note.sectionTitle].filter(Boolean).join(' · ');
    const short = note.body.length > 40 ? `${note.body.slice(0, 40)}…` : note.body;
    return (
        <li className="flex items-start gap-3 border-b border-line-subtle px-4 py-4 last:border-b-0 sm:items-center sm:px-5">
            <div className="flex min-w-0 flex-1 flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                {chip && href ? (
                    <Link
                        href={href}
                        aria-label={t.jumpTo(chip)}
                        className={cx('inline-flex w-fit max-w-full shrink-0 items-center gap-1.5 rounded-pill bg-brand-soft px-2.5 py-1 text-caption font-medium text-brand-strong tabular-nums sm:max-w-[220px]', colorTransition, focusRing, 'ui-hover:bg-brand-tint')}
                    >
                        <Play aria-hidden="true" size={12} className="shrink-0" />
                        <span className="truncate">{chip}</span>
                    </Link>
                ) : null}
                <div className="flex min-w-0 flex-col gap-0.5">
                    <p className="m-0 line-clamp-4 whitespace-pre-wrap break-words text-body text-ink" title={note.body.length > 300 ? undefined : note.body}>{note.body}</p>
                    <p className="m-0 text-caption text-ink-3">{t.savedOn(formatThaiDate(note.updatedAt || note.createdAt))}</p>
                </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
                <Button variant="secondary" size="sm" icon={Pencil} aria-label={t.editNamed(short)} onClick={onEdit} />
                <Button variant="secondary" size="sm" icon={Trash2} aria-label={t.removeNamed(short)} onClick={onRemove} />
            </div>
        </li>
    );
}

function NotesSkeleton() {
    return (
        <div role="status" aria-busy="true" aria-label={t.loading} className="flex flex-col gap-3">
            <Skeleton width={180} height={18} />
            {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="flex items-center gap-4 rounded-panel border border-line bg-surface px-5 py-4">
                    <Skeleton width={96} height={24} rounded="rounded-pill" className="shrink-0" />
                    <div className="flex flex-1 flex-col gap-2">
                        <Skeleton width="65%" height={12} />
                        <Skeleton width="30%" height={10} />
                    </div>
                </div>
            ))}
        </div>
    );
}
