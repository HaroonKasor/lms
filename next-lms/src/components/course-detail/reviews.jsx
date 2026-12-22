'use client';

import { useId, useRef, useState } from 'react';
import { Star, Trash2 } from 'lucide-react';
import { Avatar, Button, ConfirmDialog, Field, Modal, Stars, StarsInput, Textarea, cx, useToast } from '@/components/ui';
import Cover from '@/components/ui/Cover';
import { focusRing, touchTarget } from '@/components/ui/cx';
import { apiFetch } from '@/lib/client/apiFetch';
import { reviewFailure } from './errors';
import { thaiDate } from './format';
import { s } from './strings';

export const COMMENT_MAX = 1000;

/** Items without the viewer's own review (the API already excludes it; this keeps it that way). */
export function withoutMine(items, mine) {
    const list = Array.isArray(items) ? items : [];
    return mine ? list.filter((item) => Number(item.id) !== Number(mine.id)) : list;
}

/** Only a learner who finished the course and has no review yet may write one. */
export function canWriteReview({ viewer, enrollmentStatus, mine }) {
    return Boolean(viewer) && String(enrollmentStatus || '').toLowerCase() === 'completed' && !mine;
}

const fmtAverage = (value) => Number(value || 0).toLocaleString('th-TH', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

/** Average, stars, count and the 5→1 distribution bars (B1.5 / B1.3). */
export function ReviewSummary({ summary, layout = 'row' }) {
    const count = Number(summary?.count) || 0;
    const distribution = summary?.distribution || {};
    const max = Math.max(1, ...[1, 2, 3, 4, 5].map((n) => Number(distribution[n]) || 0));
    const bars = (
        <ul className="m-0 flex min-w-0 flex-1 list-none flex-col gap-2 p-0">
            {[5, 4, 3, 2, 1].map((n) => {
                const value = Number(distribution[n]) || 0;
                return (
                    <li key={n} aria-label={s.distributionLabel(n, value)} className="flex items-center gap-2 text-body-sm">
                        <span aria-hidden="true" className="w-3 text-right text-ink tabular-nums">{n}</span>
                        <Star aria-hidden="true" size={14} strokeWidth={0} className="shrink-0 fill-warn" />
                        <span aria-hidden="true" className="h-2 min-w-0 flex-1 overflow-hidden rounded-pill bg-muted">
                            <span className="block h-full rounded-pill bg-brand" style={{ width: `${Math.round((value / max) * 100)}%` }} />
                        </span>
                        <span aria-hidden="true" className="w-8 text-right text-ink-2 tabular-nums">{value.toLocaleString('th-TH')}</span>
                    </li>
                );
            })}
        </ul>
    );
    if (layout === 'panel') {
        return (
            <div className="flex flex-col gap-5">
                <div className="flex items-center gap-4">
                    <span className="text-[3rem] font-semibold leading-[4.5rem] text-ink tabular-nums">{fmtAverage(summary?.average)}</span>
                    <div className="flex flex-col gap-1">
                        <Stars value={summary?.average} />
                        <span className="text-body-sm text-ink-2">{s.reviewsOutOf(count)}</span>
                    </div>
                </div>
                {bars}
            </div>
        );
    }
    return (
        <div className="flex flex-col gap-6 sm:flex-row sm:items-center sm:gap-10">
            <div className="flex shrink-0 flex-row items-center gap-4 sm:w-[88px] sm:flex-col sm:gap-1.5">
                <span className="text-[3rem] font-semibold leading-[4.5rem] text-ink tabular-nums">{fmtAverage(summary?.average)}</span>
                <div className="flex flex-col gap-1 sm:items-center">
                    <Stars value={summary?.average} />
                    <span className="text-body-sm text-ink-2">{s.reviewsCount(count)}</span>
                </div>
            </div>
            {bars}
        </div>
    );
}

function TextAction({ onClick, tone, children, label }) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-label={label}
            className={cx('relative rounded-tag text-body-sm font-medium underline-offset-4 ui-hover:underline', tone === 'danger' ? 'text-danger-ink' : 'text-brand-strong', focusRing, touchTarget)}
        >
            {children}
        </button>
    );
}

/** One review row; the viewer's own is tinted, labelled and editable (B5.3). */
export function ReviewItem({ review, mine = false, onEdit, onDelete }) {
    return (
        <article className={cx('flex flex-col gap-3 border-t border-line-subtle px-4 py-5 sm:px-6', mine && 'bg-brand-soft')}>
            <div className="flex items-start gap-3">
                <Avatar src={review.reviewer?.avatarUrl} name={review.reviewer?.name} size="md" />
                <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <div className="flex flex-wrap items-center gap-2">
                        <span className="min-w-0 break-words text-body font-semibold text-ink">{review.reviewer?.name}</span>
                        {mine ? <span className="rounded-pill bg-surface px-2 py-px text-caption font-medium text-brand-strong">{s.yourReview}</span> : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <Stars value={review.rating} />
                        <span className="text-caption text-ink-3">{thaiDate(review.createdAt)}</span>
                    </div>
                </div>
                {mine ? (
                    <div className="flex shrink-0 items-center gap-4">
                        <TextAction onClick={onEdit} label={s.editReviewOf}>{s.edit}</TextAction>
                        <TextAction onClick={onDelete} tone="danger" label={s.deleteReviewOf}>{s.delete}</TextAction>
                    </div>
                ) : null}
            </div>
            {review.comment ? <p className="m-0 whitespace-pre-line break-words text-body text-ink">{review.comment}</p> : null}
        </article>
    );
}

/** Write / edit a review (B5.2): stars (required) + comment 0–1000. */
export function ReviewFormModal({ open, onClose, course, initial, onSubmit }) {
    return open ? <ReviewFormBody onClose={onClose} course={course} initial={initial} onSubmit={onSubmit} /> : null;
}

function ReviewFormBody({ onClose, course, initial, onSubmit }) {
    const [rating, setRating] = useState(initial?.rating || 0);
    const [comment, setComment] = useState(initial?.comment || '');
    const [touched, setTouched] = useState(false);
    const [pending, setPending] = useState(false);
    const lock = useRef(false);
    const formId = useId();
    const tooLong = comment.length > COMMENT_MAX;
    const missingRating = rating < 1;

    const submit = async (event) => {
        event.preventDefault();
        setTouched(true);
        if (missingRating || tooLong || lock.current) return;
        lock.current = true;
        setPending(true);
        try {
            await onSubmit({ rating, comment: comment.trim() });
        } finally {
            lock.current = false;
            setPending(false);
        }
    };

    return (
        <Modal
            open
            onClose={onClose}
            dismissible={!pending}
            size="md"
            title={initial ? s.reviewFormEditTitle : s.reviewFormTitle}
            footer={(
                <>
                    <Button variant="secondary" onClick={onClose} disabled={pending}>{s.cancel}</Button>
                    <Button type="submit" form={formId} disabled={missingRating || tooLong} loading={pending}>
                        {initial ? s.saveReview : s.submitReview}
                    </Button>
                </>
            )}
        >
            <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
                <div className="flex items-center gap-3">
                    <Cover src={course?.coverUrl} sizes="64px" className="h-9 w-16 shrink-0 rounded-tag" />
                    <span className="min-w-0 truncate text-body text-ink">{course?.title}</span>
                </div>
                <Field label={s.ratingLabel} required error={touched && missingRating ? s.ratingRequired : undefined}>
                    <StarsInput value={rating} onChange={setRating} disabled={pending} />
                </Field>
                <Field label={s.commentLabel} error={tooLong ? s.commentTooLong : undefined}>
                    <Textarea
                        rows={4}
                        value={comment}
                        maxLength={COMMENT_MAX}
                        onChange={(event) => {
                            setComment(event.target.value);
                            setTouched(true);
                        }}
                        disabled={pending}
                    />
                </Field>
                <p aria-live="polite" className="-mt-2 text-right text-caption text-ink-3 tabular-nums">{s.commentCount(comment.length)}</p>
            </form>
        </Modal>
    );
}

/** B5.4 delete confirm. */
export function DeleteReviewDialog({ open, review, course, onCancel, onConfirm, loading }) {
    return (
        <ConfirmDialog
            open={open}
            tone="danger"
            icon={Trash2}
            title={s.deleteReviewTitle}
            onCancel={onCancel}
            onConfirm={onConfirm}
            loading={loading}
            details={review ? [
                { label: s.detailCourse, value: course?.title },
                { label: s.detailRating, value: s.ratingValue(review.rating) },
                { label: s.detailReviewDate, value: thaiDate(review.createdAt) },
            ] : []}
            warning={s.deleteReviewWarning}
            warningTone="danger"
            confirmLabel={s.confirmDeleteReview}
        />
    );
}

/**
 * Create / edit / delete own review against /api/course-reviews, with one
 * request at a time. `onChanged` reloads whatever the page shows.
 */
export function useReviewEditor({ courseId, onChanged }) {
    const toast = useToast();
    const [form, setForm] = useState(null); // null | { initial }
    const [deleting, setDeleting] = useState(null);
    const [pending, setPending] = useState(false);
    const lock = useRef(false);

    const run = async (request, success) => {
        if (lock.current) return false;
        lock.current = true;
        setPending(true);
        try {
            const result = await request();
            if (!result.ok) {
                toast.error(reviewFailure(result));
                return false;
            }
            toast.success(success);
            await onChanged?.();
            return true;
        } finally {
            lock.current = false;
            setPending(false);
        }
    };

    const submit = async ({ rating, comment }) => {
        const editing = form?.initial;
        const ok = await run(
            () => (editing
                ? apiFetch(`/api/course-reviews/${Number(editing.id)}`, { method: 'PATCH', body: { rating, comment } })
                : apiFetch('/api/course-reviews', { method: 'POST', body: { courseId: Number(courseId), rating, comment } })),
            editing ? s.toastReviewSaved : s.toastReviewSent,
        );
        if (ok) setForm(null);
    };

    const remove = async () => {
        if (!deleting) return;
        const ok = await run(() => apiFetch(`/api/course-reviews/${Number(deleting.id)}`, { method: 'DELETE' }), s.toastReviewDeleted);
        if (ok) setDeleting(null);
    };

    return {
        form,
        openCreate: () => setForm({ initial: null }),
        openEdit: (review) => setForm({ initial: review }),
        closeForm: () => setForm(null),
        submit,
        deleting,
        openDelete: (review) => setDeleting(review),
        closeDelete: () => !pending && setDeleting(null),
        remove,
        pending,
    };
}

