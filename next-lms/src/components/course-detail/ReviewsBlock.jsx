'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Pencil } from 'lucide-react';
import { Button, EmptyState, ErrorState, buttonClasses } from '@/components/ui';
import { DeleteReviewDialog, ReviewFormModal, ReviewItem, ReviewSummary, canWriteReview, useReviewEditor, withoutMine } from './reviews';
import { SectionLink } from './sections';
import { s } from './strings';

/**
 * รีวิวจากผู้เรียน on the course page (B1.3, B5.3): summary, the viewer's own
 * review on top with แก้ไข / ลบ, then the newest few. Writes go through the
 * reviews API and the page re-renders on the server afterwards.
 */
export default function ReviewsBlock({ course, reviews, error = false, viewer, enrollmentStatus }) {
    const router = useRouter();
    const editor = useReviewEditor({ courseId: course.id, onChanged: () => router.refresh() });
    const mine = reviews?.mine || null;
    const items = withoutMine(reviews?.items, mine);
    const count = Number(reviews?.summary?.count) || 0;
    const canWrite = canWriteReview({ viewer, enrollmentStatus, mine });

    return (
        <section aria-labelledby="cd-reviews" className="flex flex-col gap-6 border-b border-line-subtle py-10">
            <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
                <h2 id="cd-reviews" className="m-0 text-h2 text-ink">{s.reviewsTitle}</h2>
                <div className="flex flex-wrap items-center gap-3">
                    {canWrite ? (
                        <Button variant="secondary" pill leadingIcon={Pencil} onClick={editor.openCreate}>{s.writeReview}</Button>
                    ) : null}
                    {count > 0 ? <SectionLink href={`/courses/${course.id}/reviews`}>{s.viewAllReviews}</SectionLink> : null}
                </div>
            </div>

            {error ? (
                <ErrorState title={s.reviewsLoadFailed} onRetry={() => router.refresh()} />
            ) : count === 0 ? (
                <EmptyState title={s.noReviews} />
            ) : (
                <>
                    <ReviewSummary summary={reviews.summary} />
                    <div className="-mx-4 border-b border-line-subtle sm:mx-0">
                        {mine ? (
                            <ReviewItem review={mine} mine onEdit={() => editor.openEdit(mine)} onDelete={() => editor.openDelete(mine)} />
                        ) : null}
                        {items.map((review) => <ReviewItem key={review.id} review={review} />)}
                    </div>
                    {count > items.length + (mine ? 1 : 0) ? (
                        <div className="flex justify-center">
                            <Link href={`/courses/${course.id}/reviews`} className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>
                                {s.viewAllReviewsCount(count)}
                            </Link>
                        </div>
                    ) : null}
                </>
            )}

            <ReviewFormModal
                open={Boolean(editor.form)}
                onClose={editor.closeForm}
                course={course}
                initial={editor.form?.initial || null}
                onSubmit={editor.submit}
            />
            <DeleteReviewDialog
                open={Boolean(editor.deleting)}
                review={editor.deleting}
                course={course}
                onCancel={editor.closeDelete}
                onConfirm={editor.remove}
                loading={editor.pending}
            />
        </section>
    );
}
