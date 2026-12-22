'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, BookOpen, CircleAlert, CircleCheck, RotateCcw, Search } from 'lucide-react';
import { Modal, ProgressBar, Select, StatusPill, buttonClasses, cx } from '@/components/ui';
import { focusRing } from '@/components/ui/cx';
import { FilterChip } from '@/components/catalog/parts';
import BookCover from './BookCover';
import { getShelf } from './api';
import { FILTERS, SORTS, parseShelfQuery, shelfRows, whenText } from './model';
import { b } from './strings';

/**
 * L7.1 ชั้นหนังสือ (Figma 351:34497), L7.2 empty (351:34625), L7.3 resume
 * prompt (351:34679), L7.4 loading / error / no results (375:2380).
 * GET /api/books lists what this learner may read; the reading state comes
 * from each book's progress (the API has no status filter, so the chips and
 * the sort work on the loaded list). Filters live in the URL.
 */
export default function BookShelf({ initial }) {
    const router = useRouter();
    const [query, setQuery] = useState(initial);
    const [state, setState] = useState({ status: 'loading', items: [], error: '' });
    const [resumeFor, setResumeFor] = useState(null);
    const seq = useRef(0);

    const load = useCallback(() => {
        seq.current += 1;
        const mine = seq.current;
        getShelf(query.q).then((res) => {
            if (mine !== seq.current) return;
            if (res.ok) setState({ status: 'ready', items: res.data.items, error: '' });
            else setState({ status: 'error', items: [], error: res.error?.message || '' });
        });
    }, [query.q]);

    useEffect(() => {
        load();
    }, [load]);

    useEffect(() => {
        const params = new URLSearchParams();
        if (query.q) params.set('q', query.q);
        if (query.filter !== 'all') params.set('filter', query.filter);
        if (query.sort !== 'recent') params.set('sort', query.sort);
        const next = `/books${params.toString() ? `?${params}` : ''}`;
        if (`${window.location.pathname}${window.location.search}` !== next) window.history.replaceState(null, '', next);
    }, [query]);

    const rows = useMemo(() => shelfRows(state.items, query), [state.items, query]);
    const retry = () => {
        setState({ status: 'loading', items: [], error: '' });
        load();
    };
    const clear = () => setQuery(parseShelfQuery({}));
    const open = (book) => (event) => {
        if (book.reading.state !== 'reading' || book.reading.page <= 1) return; // straight to the reader
        event.preventDefault();
        setResumeFor(book);
    };
    const go = (book, page) => {
        setResumeFor(null);
        router.push(`/books/${book.id}${page > 1 ? `?page=${page}` : ''}`);
    };

    let body;
    if (state.status === 'loading') {
        body = (
            <ul aria-busy="true" aria-label={b.loading} className="m-0 grid list-none grid-cols-2 gap-x-[30px] gap-y-6 p-0 sm:grid-cols-3 lg:grid-cols-5">
                {[180, 150, 190, 160, 170].map((w) => (
                    <li key={w} className="flex flex-col gap-3.5">
                        <span className="block aspect-[216/292] w-full animate-pulse rounded-tag bg-muted motion-reduce:animate-none" />
                        <span className="block h-3.5 animate-pulse rounded-tag bg-muted motion-reduce:animate-none" style={{ width: `${(w / 216) * 100}%` }} />
                        <span className="block h-2.5 w-1/2 animate-pulse rounded-tag bg-muted motion-reduce:animate-none" />
                    </li>
                ))}
            </ul>
        );
    } else if (state.status === 'error') {
        body = (
            <StateCard icon={CircleAlert} title={b.loadError} message={state.error}>
                <button type="button" onClick={retry} className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>
                    <RotateCcw aria-hidden="true" size={18} />
                    {b.retry}
                </button>
            </StateCard>
        );
    } else if (!state.items.length && !query.q) {
        body = (
            <StateCard icon={BookOpen} title={b.emptyTitle} plain>
                <Link href="/courses" className={buttonClasses({ size: 'lg', pill: true })}>
                    <ArrowRight aria-hidden="true" size={18} />
                    {b.emptyAction}
                </Link>
            </StateCard>
        );
    } else if (!rows.length) {
        body = (
            <StateCard icon={Search} title={b.noResults(query.q)}>
                <button type="button" onClick={clear} className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>
                    {b.clearFilters}
                </button>
            </StateCard>
        );
    } else {
        body = (
            <ul aria-label={b.bookList} className="m-0 grid list-none grid-cols-2 gap-x-[30px] gap-y-6 p-0 sm:grid-cols-3 lg:grid-cols-5">
                {rows.map((book) => (
                    <li key={book.id} className="min-w-0">
                        <Link href={`/books/${book.id}`} onClick={open(book)} className={cx('group flex flex-col gap-2.5 rounded-tag', focusRing)}>
                            <BookCover book={book} className="transition-transform duration-150 group-hover:-translate-y-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-y-0" />
                            <span className="sr-only">{book.title}</span>
                            {book.author ? <span className="truncate text-body-sm text-ink-2">{book.author}</span> : null}
                            <ReadingLine book={book} />
                        </Link>
                    </li>
                ))}
            </ul>
        );
    }

    return (
        <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-4 py-8 sm:px-6 lg:py-10">
            <h1 className="m-0 text-h1 text-ink max-sm:text-h2">{b.shelfTitle}</h1>
            {state.status === 'ready' && !state.items.length && !query.q ? null : (
                <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                    <div role="group" aria-label={b.filterLabel} className="-mx-1 flex gap-2 overflow-x-auto px-1 py-0.5">
                        {FILTERS.map((id) => (
                            <FilterChip key={id} active={query.filter === id} onClick={() => setQuery((prev) => ({ ...prev, filter: id }))}>
                                {b.filters[id]}
                            </FilterChip>
                        ))}
                    </div>
                    <div className="sm:w-auto">
                        <Select
                            aria-label={b.sortLabel}
                            prefix={b.sortPrefix}
                            size="lg"
                            pill
                            options={SORTS.map((id) => ({ value: id, label: b.sorts[id] }))}
                            value={query.sort}
                            onChange={(sort) => setQuery((prev) => ({ ...prev, sort }))}
                        />
                    </div>
                </div>
            )}
            {body}
            <ResumeDialog book={resumeFor} onClose={() => setResumeFor(null)} onGo={go} />
        </div>
    );
}

function ReadingLine({ book }) {
    const { state, percent } = book.reading;
    if (state === 'finished') {
        return (
            <StatusPill tone="success" icon={CircleCheck} className="w-fit">
                {b.finished}
            </StatusPill>
        );
    }
    if (state === 'unread') return <span className="text-caption text-ink-3">{b.notStarted}</span>;
    return (
        <span className="flex items-center gap-2">
            <ProgressBar value={percent} label={b.progressOf(book.title)} className="w-full max-w-[160px]" />
            <span className="text-caption font-medium text-ink-2 tabular-nums">{percent}%</span>
        </span>
    );
}

function StateCard({ icon: Icon, title, message, children, plain = false }) {
    return (
        <div className={cx('flex flex-col items-center justify-center gap-5 p-6 py-12 text-center', plain ? '' : 'rounded-control border border-line bg-surface')}>
            <span aria-hidden="true" className={cx('inline-flex items-center justify-center rounded-pill text-brand', plain ? 'size-[72px] bg-brand-soft' : 'size-20 bg-brand-soft')}>
                <Icon size={plain ? 32 : 36} />
            </span>
            <p className="m-0 text-h3 text-ink">{title}</p>
            {message ? <p className="m-0 -mt-3 text-body text-ink-2">{message}</p> : null}
            {children}
        </div>
    );
}

/** L7.3: continue from the saved page or start over. */
function ResumeDialog({ book, onClose, onGo }) {
    const page = book?.reading?.page || 1;
    return (
        <Modal
            open={Boolean(book)}
            onClose={onClose}
            title={b.resumeTitle(page)}
            size="sm"
            footer={
                <>
                    <button type="button" onClick={() => onGo(book, 1)} className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>
                        {b.startOver}
                    </button>
                    <button type="button" onClick={() => onGo(book, page)} className={buttonClasses({ size: 'lg', pill: true })}>
                        <BookOpen aria-hidden="true" size={18} />
                        {b.resume(page)}
                    </button>
                </>
            }
        >
            {book ? (
                <div className="flex flex-col gap-5">
                    <div className="flex items-center gap-4">
                        <BookCover book={book} size="sm" />
                        <div className="flex min-w-0 flex-col gap-1">
                            <p className="m-0 truncate text-body-lg font-medium text-ink">{book.title}</p>
                            {book.progress?.updatedAt ? <p className="m-0 text-body-sm text-ink-2">{b.lastRead(whenText(book.progress.updatedAt))}</p> : null}
                        </div>
                    </div>
                    <span className="flex items-center gap-2">
                        <ProgressBar value={book.reading.percent} label={b.progressOf(book.title)} className="flex-1" />
                        <span className="text-caption font-medium text-ink-2 tabular-nums">{book.reading.percent}%</span>
                    </span>
                </div>
            ) : null}
        </Modal>
    );
}
