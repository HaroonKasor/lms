'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { BookOpen, ChevronRight, Circle, CircleCheck, ExternalLink, Lock, Package } from 'lucide-react';
import { EmptyState, ErrorState, Tooltip, cx } from '@/components/ui';
import { colorTransition } from '@/components/ui/cx';
import { lessonRows } from './lessonOrder';
import { pk } from './package/strings';
import { formatTime } from './time';
import { s } from './strings';

const STATUS = {
    done: { Icon: CircleCheck, icon: 'text-success', label: s.lessonDone },
    notStarted: { Icon: Circle, icon: 'text-ink-3', label: s.lessonNotStarted },
    locked: { Icon: Lock, icon: 'text-ink-3', label: s.lessonLocked },
};

const rowClass = cx(
    'relative flex w-full items-start gap-3 px-5 py-3 text-left outline-none',
    'ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:-outline-offset-2 ui-focus-visible:outline-focus',
    colorTransition,
);

/** Done → the clips' ✓; otherwise the kind icon. No progress (staff preview) → the kind icon, no status. */
function KindIcon({ done, Icon }) {
    return done ? (
        <CircleCheck aria-hidden="true" size={20} className="mt-px shrink-0 text-success" />
    ) : (
        <Icon aria-hidden="true" size={20} className="mt-px shrink-0 text-ink-2" />
    );
}

/**
 * L9.3: a book opens the e-book reader in a new tab, at the learner's last
 * page (progress comes with the companions; no per-row request).
 */
function BookRow({ book }) {
    const lastPage = book.progress?.lastPage;
    const hint = lastPage && lastPage > 1 ? pk.openBookFrom(lastPage) : pk.openBook;
    const status = book.progress ? (book.progress.completed ? pk.bookDone : pk.bookNotDone) : null;
    return (
        <li className="flex">
            <Tooltip content={hint} placement="bottom" block>
                <a
                    href={`/books/${encodeURIComponent(book.id)}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    aria-label={[book.title, status, `${hint} ${pk.newTab}`].filter(Boolean).join(', ')}
                    className={cx(rowClass, 'cursor-pointer ui-hover:bg-hover')}
                >
                    <KindIcon done={book.progress?.completed} Icon={BookOpen} />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                        <span className="break-words text-body font-medium text-ink">{book.title}</span>
                        <span className="text-caption text-ink-3 tabular-nums">{pk.bookMeta(book.pageCount)}</span>
                    </span>
                    <ExternalLink aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-ink-3" />
                </a>
            </Tooltip>
        </li>
    );
}

/** L9.1: a lesson package opens inside the player (?package=<id>). */
function PackageRow({ pkg, courseId }) {
    const status = pkg.progress ? (pkg.progress.completed ? pk.packageDone : pk.packageNotDone) : null;
    return (
        <li>
            <Link href={`/courses/${encodeURIComponent(courseId)}/play?package=${encodeURIComponent(pkg.id)}`} className={cx(rowClass, 'cursor-pointer ui-hover:bg-hover')}>
                <KindIcon done={pkg.progress?.completed} Icon={Package} />
                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="break-words text-body font-medium text-ink">{pk.packageRow(pkg.title)}</span>
                    <span className="text-caption text-ink-3 tabular-nums">{pk.packagePages(pkg.pageCount)}</span>
                    {status ? <span className="sr-only">{status}</span> : null}
                </span>
                <ChevronRight aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-ink-3" />
            </Link>
        </li>
    );
}

/**
 * แท็บบทเรียน — Learner/PlaylistItem (155:2232): done ✓, not started ○,
 * locked 🔒 (no-skip: after the first unfinished clip). Current = tinted row
 * with a left indicator. L9.1 / L9.3 (Figma 382:48724, 412:12217): lesson
 * packages and section books sit by their course-section order around the
 * block of clips (lessonOrder.js); course-level books sit under
 * "หนังสือประกอบ". Companions come from GET /api/courses/:id/companions.
 */
export default function LessonsPanel({ items, states, onOpen, courseId, companions }) {
    const router = useRouter();
    const failed = companions?.status === 'error';
    const { rows, courseBooks } = lessonRows(items.length, companions);
    if (!rows.length && !courseBooks.length && !failed) return <EmptyState title={s.lessonsEmpty} />;
    return (
        <div className="-m-4 py-2">
            <ol aria-label={s.lessonsList} className="m-0 list-none p-0">
                {rows.map((row) => {
                    if (row.kind === 'package') return <PackageRow key={`pkg-${row.item.id}`} pkg={row.item} courseId={courseId} />;
                    if (row.kind === 'book') return <BookRow key={`book-${row.item.id}`} book={row.item} />;
                    const index = row.index;
                    const item = items[index];
                    const state = states[index] || { status: 'notStarted', current: false };
                    const { Icon, icon, label } = STATUS[state.status] || STATUS.notStarted;
                    const locked = state.status === 'locked';
                    return (
                        <li key={item.key}>
                            <button
                                type="button"
                                disabled={locked || undefined}
                                aria-current={state.current ? 'true' : undefined}
                                onClick={() => (state.current ? null : onOpen(index))}
                                className={cx(rowClass, state.current ? 'bg-brand-soft' : locked ? 'cursor-not-allowed' : 'cursor-pointer ui-hover:bg-hover')}
                            >
                                {state.current ? <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-brand" /> : null}
                                <Icon aria-hidden="true" size={20} className={cx('mt-px shrink-0', icon)} />
                                <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                    <span className={cx('break-words text-body font-medium', locked ? 'text-ink-3' : 'text-ink')}>
                                        {s.lessonTitle(index + 1, item.title)}
                                    </span>
                                    {item.durationSec ? (
                                        <span className="text-caption text-ink-3 tabular-nums">{formatTime(item.durationSec)}</span>
                                    ) : null}
                                    <span className="sr-only">{state.current ? `${s.lessonCurrent}, ${label}` : label}</span>
                                </span>
                            </button>
                        </li>
                    );
                })}
            </ol>
            {failed ? <ErrorState className="px-4 py-3" title={pk.companionsError} retryLabel={pk.retry} onRetry={() => router.refresh()} /> : null}
            {courseBooks.length ? (
                <section aria-labelledby="companion-books" className="mt-2">
                    <h3 id="companion-books" className="m-0 px-5 pb-1 pt-3 text-caption font-medium text-ink-3">
                        {pk.companionHeading}
                    </h3>
                    <ul className="m-0 list-none p-0">
                        {courseBooks.map((book) => (
                            <BookRow key={book.id} book={book} />
                        ))}
                    </ul>
                </section>
            ) : null}
        </div>
    );
}
