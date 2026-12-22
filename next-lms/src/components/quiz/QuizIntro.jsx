'use client';

import Link from 'next/link';
import { Play } from 'lucide-react';
import { Breadcrumb, Button, EmptyState, StatusPill, buttonClasses, formatThaiDate } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { attemptsLeftFor, bestScore, canStart, hasOpenAttempt, questionTotal } from './machine';
import { q } from './strings';

export const CARD = 'rounded-control border border-line bg-surface';

/** Breadcrumb + page title shared by the intro, taking-free and result screens. */
export function QuizHeading({ course, title, headingRef }) {
    return (
        <div className="flex flex-col gap-4 sm:gap-6">
            <Breadcrumb items={[{ label: course.title || q.backToCourse, href: `/courses/${course.id}` }]} />
            <h1 ref={headingRef} tabIndex={-1} className="m-0 break-words text-h3 text-ink outline-none sm:text-h2">
                {title}
            </h1>
        </div>
    );
}

function Tile({ label, value }) {
    return (
        <div className="flex min-w-0 flex-col gap-1 rounded-control-sm bg-subtle p-4">
            <dt className="text-caption text-ink-2">{label}</dt>
            <dd className="m-0 break-words text-h3 text-ink tabular-nums">{value}</dd>
        </div>
    );
}

/** L1.1 (278:4): facts, start, and the learner's past attempts. */
export default function QuizIntro({ course, quiz, starting, onStart, headingRef }) {
    const left = attemptsLeftFor(quiz);
    const startable = canStart(quiz);
    const best = bestScore(quiz.attempts);
    const total = questionTotal(quiz);
    const noQuestions = total === 0;
    const resume = hasOpenAttempt(quiz);

    return (
        <div className="flex flex-col gap-6">
            <QuizHeading course={course} title={quiz.title || q.pageTitle} headingRef={headingRef} />
            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_384px]">
                <section aria-labelledby="quiz-info" className={cx(CARD, 'flex min-w-0 flex-col gap-6 p-5 sm:p-8')}>
                    <h2 id="quiz-info" className="m-0 text-h3 text-ink">
                        {q.infoTitle}
                    </h2>
                    <dl className="m-0 grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
                        <Tile label={q.tileQuestions} value={q.questionsValue(total)} />
                        <Tile label={q.tileTime} value={quiz.timeLimitMin ? q.minutesValue(quiz.timeLimitMin) : q.noTimeLimit} />
                        <Tile label={q.tilePass} value={q.percent(quiz.passingScore)} />
                        <Tile label={q.tileAttempts} value={left === null ? q.unlimited : q.attemptsLeftValue(left, quiz.maxAttempts)} />
                    </dl>
                    {noQuestions ? <EmptyState title={q.noQuestions} className="rounded-control-sm border border-line-subtle py-6" /> : null}
                    <div className="flex flex-wrap gap-3 max-sm:flex-col">
                        <Button size="lg" pill leadingIcon={startable ? Play : undefined} onClick={onStart} disabled={!startable} loading={starting}>
                            {resume ? q.resume : startable || noQuestions ? q.start : q.exhaustedStart(quiz.maxAttempts)}
                        </Button>
                        <Link href={`/courses/${course.id}`} className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>
                            {q.backToCourse}
                        </Link>
                    </div>
                </section>

                <section aria-labelledby="quiz-past" className={cx(CARD, 'flex min-w-0 flex-col gap-4 p-5 sm:p-6')}>
                    <h2 id="quiz-past" className="m-0 text-h4 text-ink">
                        {q.pastTitle}
                    </h2>
                    {!quiz.attempts.some((attempt) => attempt.submittedAt) ? (
                        <EmptyState title={q.noPast} className="py-6" />
                    ) : (
                        <>
                            <ol className="m-0 flex list-none flex-col gap-3 p-0">
                                {quiz.attempts.filter((attempt) => attempt.submittedAt).reverse().map((attempt) => (
                                    <li key={attempt.attemptNo} className="flex items-center justify-between gap-3">
                                        <div className="flex min-w-0 flex-col gap-0.5">
                                            <span className="text-body font-semibold text-ink">{q.attemptNo(attempt.attemptNo)}</span>
                                            {attempt.submittedAt ? <span className="text-caption text-ink-2">{formatThaiDate(attempt.submittedAt)}</span> : null}
                                        </div>
                                        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                                            {attempt.timedOut ? (
                                                <StatusPill tone="warning">{q.attemptTimedOut}</StatusPill>
                                            ) : (
                                                <StatusPill tone={attempt.passed ? 'success' : 'danger'}>{q.attemptScore(attempt.score ?? 0, attempt.passed)}</StatusPill>
                                            )}
                                            {attempt.id ? (
                                                <Link
                                                    href={`/courses/${course.id}/quiz?quiz=${quiz.id}&attempt=${attempt.id}`}
                                                    aria-label={q.viewReportOf(attempt.attemptNo)}
                                                    className={buttonClasses({ variant: 'secondary', size: 'sm', pill: true })}
                                                >
                                                    {q.viewReport}
                                                </Link>
                                            ) : null}
                                        </div>
                                    </li>
                                ))}
                            </ol>
                            {best !== null ? (
                                <>
                                    <hr className="m-0 border-0 border-t border-line-subtle" />
                                    <div className="flex items-center justify-between text-body">
                                        <span className="text-ink-2">{q.bestScore}</span>
                                        <span className="font-semibold text-ink tabular-nums">{q.percent(best)}</span>
                                    </div>
                                </>
                            ) : null}
                        </>
                    )}
                </section>
            </div>
        </div>
    );
}
