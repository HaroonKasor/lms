'use client';

import { useEffect, useId, useState } from 'react';
import { NotebookPen, Pencil, Trash2 } from 'lucide-react';
import { Button, ConfirmDialog, EmptyState, ErrorState, Menu, Skeleton, Textarea, cx, formatThaiDate, useToast } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { NOTE_MAX, createNote, deleteNote, notePosition, updateNote } from './notesApi';
import { formatTime } from './time';
import { s } from './strings';

const COUNTER_FROM = NOTE_MAX - 500;

function TimeChip({ seconds, onClick, label }) {
    if (seconds === null || seconds === undefined) return <span className="w-14 shrink-0 pt-0.5 font-code text-caption text-ink-3">{s.noTime}</span>;
    const time = formatTime(seconds);
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={label || s.seekTo(time)}
            className={cx(
                'relative h-[22px] shrink-0 cursor-pointer rounded-tag px-1.5 font-code text-caption font-medium text-brand-strong tabular-nums ui-hover:bg-brand-soft',
                colorTransition,
                focusRing,
            )}
        >
            {time}
        </button>
    );
}

function Composer({ courseId, mediaItemId, getTime, onCreated }) {
    const toast = useToast();
    const fieldId = useId();
    const [body, setBody] = useState('');
    const [at, setAt] = useState(null);
    const [saving, setSaving] = useState(false);
    const text = body.trim();

    // The note is pinned to the moment the learner starts writing it.
    const capture = () => {
        if (!body) setAt(notePosition(getTime()));
    };

    const submit = async (event) => {
        event.preventDefault();
        if (!text || saving) return;
        if (text.length > NOTE_MAX) {
            toast.error(s.noteTooLong(NOTE_MAX));
            return;
        }
        setSaving(true);
        const positionSeconds = at ?? notePosition(getTime());
        const result = await createNote({ courseId, mediaItemId, positionSeconds, body: text });
        setSaving(false);
        if (!result.ok) {
            toast.error(result.error?.message);
            return;
        }
        if (result.data?.item) onCreated(result.data.item);
        setBody('');
        setAt(null);
        toast.success(s.noteSaved);
    };

    return (
        <form onSubmit={submit} className="flex flex-col gap-2 border-b border-line pb-4">
            <div className="flex items-center gap-2">
                <label htmlFor={fieldId} className="text-body font-semibold text-ink">{s.noteLabel}</label>
                {at !== null ? <span className="font-code text-caption font-medium text-brand-strong tabular-nums">{s.noteAt(formatTime(at))}</span> : null}
            </div>
            <Textarea
                id={fieldId}
                value={body}
                rows={3}
                maxLength={NOTE_MAX}
                onFocus={capture}
                onChange={(event) => {
                    if (!body && event.target.value) capture();
                    setBody(event.target.value);
                }}
                disabled={saving}
            />
            <div className="flex items-center justify-end gap-3">
                {body.length >= COUNTER_FROM ? (
                    <span className="mr-auto text-caption text-ink-3 tabular-nums">{s.noteCount(body.length, NOTE_MAX)}</span>
                ) : null}
                <Button type="submit" leadingIcon={NotebookPen} loading={saving} disabled={!text}>
                    {s.addNote}
                </Button>
            </div>
        </form>
    );
}

function EditForm({ note, onCancel, onSaved }) {
    const toast = useToast();
    const fieldId = useId();
    const [draft, setDraft] = useState(note.body);
    const [saving, setSaving] = useState(false);

    const save = async (event) => {
        event.preventDefault();
        const text = draft.trim();
        if (!text || saving) return;
        if (text === note.body) {
            onCancel();
            return;
        }
        setSaving(true);
        const result = await updateNote(note.id, { body: text });
        setSaving(false);
        if (!result.ok) {
            toast.error(result.error?.message);
            return;
        }
        onSaved(result.data?.item || { ...note, body: text });
        toast.success(s.noteUpdated);
    };

    return (
        <form onSubmit={save} className="flex flex-col gap-2">
            <label htmlFor={fieldId} className="sr-only">{s.editNote}</label>
            <Textarea
                id={fieldId}
                value={draft}
                rows={3}
                maxLength={NOTE_MAX}
                autoFocus
                onChange={(event) => setDraft(event.target.value)}
                onKeyDown={(event) => {
                    if (event.key === 'Escape') {
                        event.preventDefault();
                        onCancel();
                    }
                }}
                disabled={saving}
            />
            <div className="flex justify-end gap-2">
                <Button variant="secondary" size="sm" onClick={onCancel} disabled={saving}>
                    {s.cancelEdit}
                </Button>
                <Button type="submit" size="sm" loading={saving} disabled={!draft.trim()}>
                    {s.saveNote}
                </Button>
            </div>
        </form>
    );
}

function NoteRow({ note, onSeek, onEdit, onDelete, editing, onCancelEdit, onSaved }) {
    return (
        <li className="flex items-start gap-2 border-b border-line-subtle py-3 last:border-b-0">
            <TimeChip seconds={note.positionSeconds} onClick={() => onSeek(note)} />
            <div className="min-w-0 flex-1">
                {editing ? (
                    <EditForm note={note} onCancel={onCancelEdit} onSaved={onSaved} />
                ) : (
                    <>
                        <p className="m-0 whitespace-pre-wrap break-words text-body text-ink">{note.body}</p>
                        <p className="m-0 mt-1 text-caption text-ink-3">{formatThaiDate(note.updatedAt || note.createdAt)}</p>
                    </>
                )}
            </div>
            {!editing ? (
                <Menu
                    label={s.noteActions}
                    items={[
                        { label: s.editNote, icon: Pencil, onSelect: onEdit },
                        { type: 'separator' },
                        { label: s.deleteNote, icon: Trash2, tone: 'danger', onSelect: onDelete },
                    ]}
                />
            ) : null}
        </li>
    );
}

function NotesSkeleton() {
    return (
        <div aria-busy="true" className="flex flex-col">
            <span className="sr-only">{s.loadingNotes}</span>
            {[0, 1, 2].map((key) => (
                <div key={key} className="flex gap-3 border-b border-line-subtle py-3">
                    <Skeleton width={44} />
                    <div className="flex flex-1 flex-col gap-2">
                        <Skeleton width="100%" />
                        <Skeleton width="60%" />
                    </div>
                </div>
            ))}
        </div>
    );
}

/**
 * แท็บโน้ต: write a note pinned to the current second, see this course's
 * notes (newest first), jump to a note's moment, edit or delete your own.
 * Bodies are plain text, rendered as React text with pre-wrap.
 */
export default function NotesPanel({ courseId, mediaItemId, notes, getTime, onSeekNote }) {
    const toast = useToast();
    const [editingId, setEditingId] = useState(null);
    const [deleting, setDeleting] = useState(null);
    const { ensure } = notes;

    useEffect(() => {
        ensure();
    }, [ensure]);

    const confirmDelete = async () => {
        const target = deleting;
        if (!target) return;
        const result = await deleteNote(target.id);
        // Already gone counts as done.
        if (!result.ok && result.status !== 404) {
            toast.error(result.error?.message);
            return;
        }
        notes.removed(target.id);
        setDeleting(null);
        toast.success(s.noteDeleted);
    };

    let list;
    if (notes.status === 'idle' || notes.status === 'loading') list = <NotesSkeleton />;
    else if (notes.status === 'error') list = <ErrorState title={s.notesError} message={notes.error} onRetry={() => notes.load(1)} />;
    else if (!notes.items.length) list = <EmptyState icon={NotebookPen} title={s.notesEmpty} />;
    else {
        list = (
            <>
                <ul aria-label={s.notesList} className="list-none">
                    {notes.items.map((note) => (
                        <NoteRow
                            key={note.id}
                            note={note}
                            editing={editingId === note.id}
                            onSeek={onSeekNote}
                            onEdit={() => setEditingId(note.id)}
                            onCancelEdit={() => setEditingId(null)}
                            onSaved={(item) => {
                                notes.replaced(item);
                                setEditingId(null);
                            }}
                            onDelete={() => setDeleting(note)}
                        />
                    ))}
                </ul>
                {notes.items.length < notes.total ? (
                    <div className="flex justify-center pt-3">
                        <Button variant="secondary" size="sm" loading={notes.loadingMore} onClick={() => notes.load(notes.page + 1)}>
                            {s.loadMore}
                        </Button>
                    </div>
                ) : null}
            </>
        );
    }

    return (
        <div className="flex flex-col gap-3">
            <Composer courseId={courseId} mediaItemId={mediaItemId} getTime={getTime} onCreated={notes.added} />
            {list}
            <ConfirmDialog
                open={Boolean(deleting)}
                tone="danger"
                title={s.deleteTitle}
                details={deleting ? [
                    { label: s.detailTime, value: deleting.positionSeconds === null || deleting.positionSeconds === undefined ? s.noTime : formatTime(deleting.positionSeconds) },
                    { label: s.detailBody, value: deleting.body.length > 120 ? `${deleting.body.slice(0, 120)}…` : deleting.body },
                ] : []}
                warning={s.deleteWarning}
                confirmLabel={s.deleteConfirm}
                onCancel={() => setDeleting(null)}
                onConfirm={confirmDelete}
            />
        </div>
    );
}
