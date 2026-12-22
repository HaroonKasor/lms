'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ErrorState, Skeleton, buttonClasses } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { QuizHeading } from './QuizIntro';
import QuizResult from './QuizResult';
import { reportFromAttempt } from './machine';
import { q } from './strings';

const CARD = 'rounded-panel border border-line bg-surface';

function ReportSkeleton() {
    return (
        <div aria-busy="true" className="flex flex-col gap-6">
            <span className="sr-only" role="status">
                {q.reportLoading}
            </span>
            <Skeleton width={220} height={16} />
            <Skeleton width="50%" height={32} />
            <div className={cx(CARD, 'flex flex-col gap-4 p-5 sm:flex-row sm:items-center sm:gap-12 sm:p-8')}>
                <Skeleton width={120} height={56} />
                <div className="grid flex-1 grid-cols-2 gap-3">
                    {[0, 1, 2, 3].map((i) => (
                        <Skeleton key={i} height={20} />
                    ))}
                </div>
            </div>
            <div className={cx(CARD, 'flex flex-col gap-3 p-5 sm:p-6')}>
                {[0, 1, 2].map((i) => (
                    <Skeleton key={i} height={48} />
                ))}
            </div>
        </div>
    );
}

/**
 * Read-only report of one submitted attempt (the product's assessment report
 * step, after launch → attempt → result). Loads GET /api/quizzes/attempts/:id,
 * which only answers the attempt's owner and releases review rows by the
 * quiz's review mode. An unsubmitted or foreign attempt is "not found" here.
 */
export default function QuizReport({ course, quiz, attemptId, fetcher, headingRef }) {
    const [view, setView] = useState({ status: 'loading', report: null, error: null });
    const [reload, setReload] = useState(0);
    const focused = useRef(false);

    useEffect(() => {
        let alive = true;
        (async () => {
            const response = await fetcher(`/api/quizzes/attempts/${attemptId}`);
            if (!alive) return;
            if (!response.ok) {
                if (response.status === 404 || response.status === 403) setView({ status: 'notFound', report: null, error: null });
                else setView({ status: 'error', report: null, error: response.error?.message || null });
                return;
            }
            const report = reportFromAttempt(response.data, quiz);
            setView(report ? { status: 'ready', report, error: null } : { status: 'notFound', report: null, error: null });
        })();
        return () => {
            alive = false;
        };
    }, [fetcher, attemptId, quiz, reload]);

    useEffect(() => {
        if (view.status === 'ready' && !focused.current) {
            focused.current = true;
            headingRef?.current?.focus();
        }
    }, [view.status, headingRef]);

    const retry = useCallback(() => {
        setView({ status: 'loading', report: null, error: null });
        setReload((value) => value + 1);
    }, []);

    if (view.status === 'loading') return <ReportSkeleton />;
    if (view.status !== 'ready') {
        const backToQuiz = (
            <Link href={`/courses/${course.id}/quiz?quiz=${quiz.id}`} className={buttonClasses({ variant: 'secondary', pill: true })}>
                {q.backToQuiz}
            </Link>
        );
        return (
            <div className="flex flex-col gap-6">
                <QuizHeading course={course} title={quiz.title || q.pageTitle} headingRef={headingRef} />
                <div className={cx(CARD, 'flex flex-col items-center gap-4 p-5 sm:p-8')}>
                    {view.status === 'error' ? (
                        <ErrorState title={q.reportLoadError} message={view.error} onRetry={retry} retryLabel={q.retry} className="px-0 py-0" />
                    ) : (
                        <ErrorState title={q.reportNotFound} className="px-0 py-0" />
                    )}
                    {backToQuiz}
                </div>
            </div>
        );
    }

    const { report } = view;
    return (
        <QuizResult
            course={course}
            quiz={quiz}
            mode="report"
            attemptNo={report.attemptNo}
            state={{ result: report.result, submittedAnswers: report.answers, total: report.total, auto: false }}
            questionnaireAvailable={false}
            headingRef={headingRef}
        />
    );
}
