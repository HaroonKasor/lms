'use client';

import Link from 'next/link';
import { ArrowRight, CircleCheck, CircleHelp, CircleX, RotateCcw, TriangleAlert } from 'lucide-react';
import { Button, StatusPill, buttonClasses, formatThaiDate } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { CARD, QuizHeading } from './QuizIntro';
import { q } from './strings';

function formatDateTime(value) {
    const date = value instanceof Date ? value : value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return '';
    const time = `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`;
    return `${formatThaiDate(date)} ${time}`;
}

function durationText(ms) {
    const minutes = Math.round((Number(ms) || 0) / 60_000);
    return minutes >= 1 ? q.durationMinutes(minutes) : q.durationUnderMinute;
}

function Fact({ label, value }) {
    return (
        <div className="contents">
            <dt className="text-ink-2">{label}</dt>
            <dd className="m-0 min-w-0 break-words font-semibold text-ink tabular-nums">{value}</dd>
        </div>
    );
}

const REVIEW_ICON = {
    correct: { Icon: CircleCheck, className: 'text-success', pill: 'success', label: q.correct },
    wrong: { Icon: CircleX, className: 'text-danger', pill: 'danger', label: q.wrong },
    blank: { Icon: CircleHelp, className: 'text-ink-3', pill: 'neutral', label: q.notAnswered },
};

/** "เฉลยรายข้อ": only drawn when the submit response carried an answer key. */
function Review({ rows }) {
    return (
        <section aria-labelledby="quiz-review" className="flex flex-col gap-4">
            <h2 id="quiz-review" className="m-0 text-h3 text-ink">
                {q.reviewTitle}
            </h2>
            <ol className={cx(CARD, 'm-0 list-none overflow-hidden p-0')}>
                {rows.map((row) => {
                    const look = REVIEW_ICON[row.status];
                    return (
                        <li key={row.index} className="flex items-start gap-4 border-b border-line-subtle px-4 py-4 last:border-b-0 sm:px-6">
                            <look.Icon aria-hidden="true" size={24} className={cx('shrink-0', look.className)} />
                            <div className="flex min-w-0 flex-1 flex-col gap-1">
                                <p className="m-0 break-words text-body font-semibold text-ink">{q.reviewQuestion(row.index + 1, row.text)}</p>
                                <p className="m-0 break-words text-body-sm text-ink-2">
                                    {q.yourAnswer} {row.yourAnswer ?? q.notAnswered}
                                </p>
                                {row.status !== 'correct' && row.keyAnswer ? (
                                    <p className="m-0 break-words text-body-sm font-medium text-success-ink">
                                        {q.answerKey} {row.keyAnswer}
                                    </p>
                                ) : null}
                                {row.explanation ? <p className="m-0 whitespace-pre-line break-words text-body-sm text-ink-2">{row.explanation}</p> : null}
                            </div>
                            <StatusPill tone={look.pill}>{look.label}</StatusPill>
                        </li>
                    );
                })}
            </ol>
        </section>
    );
}

/**
 * L1.4 passed · L1.5 failed, can retry · L1.6 attempts used up ·
 * L1.7 time up, auto-submitted. The per-question review renders only when the
 * submit response carried it (attempt flow with reviewMode score/answers).
 */
export default function QuizResult({ course, quiz, state, questionnaireAvailable, onRetry, headingRef, mode = 'result', attemptNo = null }) {
    const result = state.result;
    const answered = Object.keys(state.submittedAnswers || {}).length;
    const blank = Math.max(0, state.total - answered);
    const left = result.attemptsLeft;
    const canRetry = left === null || left > 0;
    const exhausted = !canRetry;
    const reviewRows = Array.isArray(result.reviewRows) ? result.reviewRows : [];
    const scoreKnown = result.score !== null && !result.serverTimedOut;
    const duration = durationText(result.durationMs);

    const retryLabel = left === null ? q.retryUnlimited : canRetry ? q.retryLeft(left) : q.retryExhausted(result.maxAttempts ?? result.attemptsUsed);
    const backLink = (primary) => (
        <Link href={`/courses/${course.id}`} className={buttonClasses({ variant: primary ? 'primary' : 'secondary', size: 'lg', pill: true })}>
            {q.backToCourse}
        </Link>
    );
    const retryButton = (primary) => (
        <Button variant={primary ? 'primary' : 'secondary'} size="lg" pill leadingIcon={RotateCcw} onClick={onRetry} disabled={exhausted}>
            {retryLabel}
        </Button>
    );

    let actions;
    if (mode === 'report') {
        // A past attempt's report is read-only: back to the quiz (where a new
        // attempt starts, under the server's limits) or to the course.
        actions = (
            <>
                <Link href={`/courses/${course.id}/quiz?quiz=${quiz.id}`} className={buttonClasses({ variant: 'primary', size: 'lg', pill: true })}>
                    {q.backToQuiz}
                </Link>
                {backLink(false)}
            </>
        );
    } else if (result.passed && questionnaireAvailable) {
        actions = (
            <>
                <Link href={`/courses/${course.id}/questionnaire`} className={buttonClasses({ size: 'lg', pill: true })}>
                    <ArrowRight aria-hidden="true" size={18} className="shrink-0" />
                    {q.toQuestionnaire}
                </Link>
                {canRetry ? retryButton(false) : backLink(false)}
            </>
        );
    } else if (result.passed) {
        actions = (
            <>
                {backLink(true)}
                {canRetry ? retryButton(false) : null}
            </>
        );
    } else if (canRetry) {
        actions = (
            <>
                {retryButton(true)}
                {backLink(false)}
            </>
        );
    } else {
        actions = (
            <>
                {backLink(true)}
                {retryButton(false)}
            </>
        );
    }

    return (
        <div className="flex flex-col gap-6">
            <QuizHeading course={course} title={mode === 'report' && attemptNo ? q.reportTitle(attemptNo, quiz.title || q.pageTitle) : q.resultTitle(quiz.title || q.pageTitle)} headingRef={headingRef} />

            {state.auto || result.serverTimedOut || result.lateGraded ? (
                <div role="status" className="flex items-start gap-2.5 rounded-control-sm border border-warn bg-warn-soft p-3 text-body text-ink sm:px-4">
                    <TriangleAlert aria-hidden="true" size={20} className="mt-px shrink-0 text-warn-icon" />
                    <p className="m-0 min-w-0">{result.serverTimedOut ? q.serverTimeoutBanner : q.timeUpBanner(answered, blank)}</p>
                </div>
            ) : null}

            <section aria-label={q.resultTitle(quiz.title || q.pageTitle)} className={cx(CARD, 'flex flex-col gap-6 p-5 sm:p-8 lg:flex-row lg:items-center lg:gap-12')}>
                <div className="flex shrink-0 flex-col items-start gap-2">
                    {scoreKnown ? (
                        <p className={cx('m-0 text-stat tabular-nums', result.passed ? 'text-brand-strong' : 'text-danger-ink')}>{q.percent(result.score)}</p>
                    ) : null}
                    {result.serverTimedOut ? (
                        <StatusPill tone="warning">{q.timedOutPill}</StatusPill>
                    ) : (
                        <StatusPill tone={result.passed ? 'success' : 'danger'}>{result.passed ? q.passed : q.failed}</StatusPill>
                    )}
                    {scoreKnown && result.correct !== null && result.total ? (
                        <p className="m-0 text-body text-ink-2">{q.correctOf(result.correct, result.total)}</p>
                    ) : null}
                </div>
                <dl className="m-0 grid min-w-0 flex-1 grid-cols-[112px_minmax(0,1fr)] gap-x-4 gap-y-3 text-body">
                    <Fact label={q.factPass} value={q.percent(quiz.passingScore)} />
                    <Fact label={q.factAttempt} value={q.attemptOf(result.attemptsUsed, result.maxAttempts)} />
                    {result.submittedAt ? <Fact label={q.factSubmitted} value={formatDateTime(result.submittedAt)} /> : null}
                    {result.durationMs === null ? null : (
                        <Fact label={q.factDuration} value={state.auto || result.serverTimedOut || result.lateGraded ? q.durationTimeUp(duration) : duration} />
                    )}
                </dl>
                <div className="flex shrink-0 flex-col gap-3 max-lg:[&>*]:w-full lg:items-end">{actions}</div>
            </section>

            {reviewRows.length ? <Review rows={reviewRows} /> : null}
        </div>
    );
}
