'use client';

import { useCallback, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { Pencil } from 'lucide-react';
import { Breadcrumb, Button, EmptyState, ErrorState, Pagination, Select, Skeleton } from '@/components/ui';
import { apiFetch } from '@/lib/client/apiFetch';
import { DeleteReviewDialog, ReviewFormModal, ReviewItem, ReviewSummary, canWriteReview, useReviewEditor, withoutMine } from './reviews';
import { s } from './strings';

export const PAGE_SIZE = 10;
const SORTS = ['newest', 'highest', 'lowest'];

function ListSkeleton() {
    return (
        <div aria-busy="true" aria-label={s.loading} className="flex flex-col">
            {[0, 1, 2].map((n) => (
                <div key={n} className="flex flex-col gap-3 border-t border-line-subtle px-6 py-5">
                    <div className="flex items-center gap-3">
                        <Skeleton width={36} height={36} rounded="rounded-pill" />
                        <div className="flex flex-col gap-2">
                            <Skeleton width={140} />
                            <Skeleton width={100} height={12} />
                        </div>
                    </div>
                    <Skeleton width="70%" />
                </div>
            ))}
        </div>
    );
}

/**
 * B1.5 รีวิวทั้งหมด: summary panel, sortable paged list, the viewer's own
 * review on top (B5.3) with edit / delete (B5.2, B5.4). Page 1 newest comes
 * from the server; other pages and sorts load here.
 */
export default function ReviewsPageView({ course, initial, initialError = false, viewer, enrollmentStatus }) {
    const router = useRouter();
    const [data, setData] = useState(initial);
    const [state, setState] = useState(initialError ? 'error' : 'ready');
    const [sort, setSort] = useState('newest');
    const [page, setPage] = useState(1);
    const request = useRef(0);

    const load = useCallback(async (nextPage, nextSort) => {
        const ticket = ++request.current;
        setState('loading');
        const query = new URLSearchParams({ courseId: String(course.id), page: String(nextPage), pageSize: String(PAGE_SIZE), sort: nextSort });
        const result = await apiFetch(`/api/course-reviews?${query}`);
        if (ticket !== request.current) return;
        if (result.ok) {
            setData(result.data);
            setState('ready');
        } else {
            setState('error');
        }
    }, [course.id]);

    const editor = useReviewEditor({
        courseId: course.id,
        onChanged: async () => {
            await load(page, sort);
            router.refresh();
        },
    });

    const mine = data?.mine || null;
    const items = withoutMine(data?.items, mine);
    const total = Number(data?.total) || 0;
    const count = Number(data?.summary?.count) || 0;
    const canWrite = canWriteReview({ viewer, enrollmentStatus, mine });

    const changeSort = (value) => {
        if (!SORTS.includes(value)) return;
        setSort(value);
        setPage(1);
        load(1, value);
    };
    const changePage = (value) => {
        setPage(value);
        load(value, sort);
    };

    let list;
    if (state === 'loading') list = <ListSkeleton />;
    else if (state === 'error') list = <ErrorState title={s.reviewsLoadFailed} onRetry={() => load(page, sort)} />;
    else if (!mine && items.length === 0) list = <EmptyState title={s.noReviews} />;
    else {
        list = (
            <div className="border-b border-line-subtle">
                {mine && page === 1 ? (
                    <ReviewItem review={mine} mine onEdit={() => editor.openEdit(mine)} onDelete={() => editor.openDelete(mine)} />
                ) : null}
                {items.map((review) => <ReviewItem key={review.id} review={review} />)}
            </div>
        );
    }

    return (
        <div className="bg-canvas">
            <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-4 pb-16 pt-6 sm:px-6 xl:px-0">
                <Breadcrumb size="md" items={[{ label: course.title, href: `/courses/${course.id}` }]} />
                <div className="flex flex-wrap items-center justify-between gap-3">
                    <h1 className="m-0 text-h1 text-ink">{s.reviewsPageTitle}</h1>
                    {canWrite ? <Button pill leadingIcon={Pencil} onClick={editor.openCreate}>{s.writeReview}</Button> : null}
                </div>

                <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[360px_minmax(0,1fr)]">
                    <aside className="rounded-panel border border-line bg-surface p-6">
                        {data?.summary ? <ReviewSummary summary={data.summary} layout="panel" /> : <Skeleton width="60%" height={48} />}
                    </aside>

                    <section aria-labelledby="reviews-list" className="min-w-0 rounded-panel border border-line bg-surface">
                        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-5 sm:px-6">
                            <h2 id="reviews-list" className="m-0 text-h3 text-ink">{s.reviewsCount(count)}</h2>
                            <div className="w-full sm:w-[220px]">
                                <Select
                                    aria-label={s.sortLabel}
                                    prefix={s.sortPrefix}
                                    options={SORTS.map((value) => ({ value, label: s.sort[value] }))}
                                    value={sort}
                                    onChange={changeSort}
                                />
                            </div>
                        </div>
                        {list}
                        {state === 'ready' && total > PAGE_SIZE ? (
                            <div className="px-4 py-4 sm:px-6">
                                <Pagination page={page} pageSize={PAGE_SIZE} total={total} onPageChange={changePage} unit={s.reviewsUnit} />
                            </div>
                        ) : null}
                    </section>
                </div>
            </div>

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
        </div>
    );
}
