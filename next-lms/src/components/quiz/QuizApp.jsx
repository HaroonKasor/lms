'use client';

import { useCallback, useEffect, useReducer, useRef, useState } from 'react';
import Link from 'next/link';
import { ClipboardList, TriangleAlert } from 'lucide-react';
import { Breadcrumb, ConfirmDialog, EmptyState, ErrorState, buttonClasses, useToast } from '@/components/ui';
import Skeleton from '@/components/ui/Skeleton';
import { cx } from '@/components/ui/cx';
import { CONTAINER } from '@/components/catalog/layoutClasses';
import { apiFetch } from '@/lib/client/apiFetch';
import QuizIntro, { CARD } from './QuizIntro';
import QuizReport from './QuizReport';
import QuizResult from './QuizResult';
import QuizTaking from './QuizTaking';
import {
    announcementFor,
    answersPayload,
    attemptAnswersPayload,
    attemptReview,
    buildReview,
    canStart,
    initialQuizState,
    normalizeAttempt,
    questionTotal,
    responseFor,
    quizReducer,
    sanitizeQuizDetail,
    sanitizeQuizList,
    secondsLeft,
    toResult,
    unansweredIndexes,
    unansweredLabels,
} from './machine';
import { localDeadline, readServerStart } from './serverClock';
import { q } from './strings';

const PAGE = 'min-h-[calc(100dvh-68px)] bg-canvas';
const SAVE_DEBOUNCE_MS = 800;

/** The server has no attempt routes yet: Next's own 404 page (no coded error) or 405. */
export function attemptRoutesMissing(result) {
    return result?.status === 405 || (result?.status === 404 && (!result.error?.code || result.error.code === 'NOT_FOUND'));
}

/** API failure → Thai text the learner can act on (backend text wins when specific and Thai). */
export function quizError(result) {
    const code = result?.error?.code || result?.data?.code;
    if (q.errors[code]) return q.errors[code];
    const message = result?.error?.message;
    if (result?.status === 403) return q.errors.ENROLLMENT_REQUIRED;
    if (result?.status === 404) return q.errors.NOT_FOUND;
    if (message && /[฀-๿]/.test(message)) return message;
    return q.errors.generic;
}

function LoadingSkeleton() {
    return (
        <div aria-busy="true" className="flex flex-col gap-6">
            <span className="sr-only" role="status">
                {q.loading}
            </span>
            <Skeleton width={220} height={16} />
            <Skeleton width="50%" height={32} />
            <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_384px]">
                <div className={cx(CARD, 'flex flex-col gap-6 p-5 sm:p-8')}>
                    <Skeleton width={160} height={24} />
                    <div className="grid grid-cols-2 gap-4 xl:grid-cols-4">
                        {[0, 1, 2, 3].map((i) => (
                            <Skeleton key={i} height={78} rounded="rounded-control-sm" />
                        ))}
                    </div>
                    <Skeleton width={200} height={44} rounded="rounded-pill" />
                </div>
                <div className={cx(CARD, 'flex flex-col gap-4 p-6')}>
                    <Skeleton width={120} height={24} />
                    <Skeleton height={40} />
                </div>
            </div>
        </div>
    );
}

/** Several published quizzes in one course: pick one (the API lists them per course). */
function QuizPicker({ course, quizzes }) {
    return (
        <div className="flex flex-col gap-6">
            <div className="flex flex-col gap-4 sm:gap-6">
                <Breadcrumb items={[{ label: course.title || q.backToCourse, href: `/courses/${course.id}` }]} />
                <h1 className="m-0 text-h3 text-ink sm:text-h2">{q.pickTitle}</h1>
            </div>
            <ul className={cx(CARD, 'm-0 list-none p-0')}>
                {quizzes.map((quiz) => (
                    <li key={quiz.id} className="flex flex-wrap items-center justify-between gap-3 border-b border-line-subtle px-5 py-4 last:border-b-0 sm:px-6">
                        <div className="flex min-w-0 flex-col gap-0.5">
                            <span className="break-words text-body-lg font-medium text-ink">{quiz.title || q.pageTitle}</span>
                            <span className="text-body-sm text-ink-2">{q.pickMeta(quiz.passingScore, quiz.timeLimitMin)}</span>
                        </div>
                        <Link href={`/courses/${course.id}/quiz?quiz=${quiz.id}`} className={buttonClasses({ variant: 'secondary', pill: true })}>
                            {q.open}
                        </Link>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** Ticks once a second while `active`; recomputes at once when the tab wakes up. */
function useNow(active, now) {
    const [value, setValue] = useState(() => now());
    useEffect(() => {
        if (!active) return undefined;
        const tick = () => setValue(now());
        const first = setTimeout(tick, 0);
        const id = setInterval(tick, 500);
        document.addEventListener('visibilitychange', tick);
        return () => {
            clearTimeout(first);
            clearInterval(id);
            document.removeEventListener('visibilitychange', tick);
        };
    }, [active, now]);
    return value;
}

const defaultNow = () => Date.now();

/**
 * Course quiz (L1.1–L1.7). The server page has already checked the session,
 * the course and the enrolment; this component loads the quiz through
 * GET /api/quizzes, then runs one attempt: the server attempt flow when the
 * API has it (start/resume, server deadline, autosave, review), otherwise
 * the legacy one-shot POST /api/quizzes.
 */
export default function QuizApp({ course, quizId, attemptId = null, fetcher = apiFetch, now = defaultNow, serverStart = readServerStart }) {
    const toast = useToast();
    const [load, setLoad] = useState({ status: 'loading', quiz: null, list: [], error: null });
    const [reload, setReload] = useState(0);
    const [state, dispatch] = useReducer(quizReducer, initialQuizState);
    const [starting, setStarting] = useState(false);
    const [questionnaireAvailable, setQuestionnaireAvailable] = useState(false);
    const [announcement, setAnnouncement] = useState('');
    const stateRef = useRef(state);
    const quizRef = useRef(load.quiz);
    useEffect(() => {
        stateRef.current = state;
        quizRef.current = load.quiz;
    });
    const [paper, setPaper] = useState(null); // { mode: 'attempt' | 'legacy', attemptId, questions }
    const paperRef = useRef(null);
    useEffect(() => {
        paperRef.current = paper;
    }, [paper]);
    const savedRef = useRef({});
    const saveWarned = useRef(false);
    const submitRef = useRef(null);
    const submitLock = useRef(false);
    const headingRef = useRef(null);
    const prevSecondsRef = useRef(null);

    const fetchDetail = useCallback(
        async (id) => {
            const result = await fetcher(`/api/quizzes?id=${id}`);
            if (!result.ok) return { ok: false, result };
            const quiz = sanitizeQuizDetail(result.data);
            // A quiz id from another course is "not found" here, even if the
            // learner is enrolled there: the page is this course's quiz.
            if (!quiz || Number(result.data?.courseId) !== Number(course.id)) return { ok: false, result: { status: 404 } };
            return { ok: true, quiz };
        },
        [fetcher, course.id],
    );

    useEffect(() => {
        let alive = true;
        (async () => {
            let id = quizId;
            if (!id) {
                const listed = await fetcher(`/api/quizzes?courseId=${course.id}`);
                if (!alive) return;
                if (!listed.ok) return setLoad({ status: 'error', quiz: null, list: [], error: quizError(listed) });
                const list = sanitizeQuizList(listed.data);
                if (list.length === 0) return setLoad({ status: 'empty', quiz: null, list, error: null });
                if (list.length > 1) return setLoad({ status: 'pick', quiz: null, list, error: null });
                id = list[0].id;
            }
            const detail = await fetchDetail(id);
            if (!alive) return;
            if (!detail.ok) setLoad({ status: 'error', quiz: null, list: [], error: quizError(detail.result) });
            else setLoad({ status: 'ready', quiz: detail.quiz, list: [], error: null });
        })();
        return () => {
            alive = false;
        };
    }, [fetcher, fetchDetail, course.id, quizId, reload]);

    const retryLoad = () => {
        setLoad((current) => ({ ...current, status: 'loading' }));
        setReload((value) => value + 1);
    };

    // Focus the page heading when a whole screen changes (intro ↔ result).
    useEffect(() => {
        if (state.phase === 'result' || (state.phase === 'intro' && load.status === 'ready' && reload > 0)) headingRef.current?.focus();
    }, [state.phase, load.status, reload]);

    // ---- Start ---------------------------------------------------------------
    // The attempt flow (server start/resume, expiresAt, autosave) is tried first.
    // A server without the attempt routes answers a plain 404/405; legacy
    // quizzes then fall back to the one-shot POST /api/quizzes.
    const start = async () => {
        const quiz = load.quiz;
        if (!quiz || starting) return;
        setStarting(true);
        try {
            // Re-read the attempts first: another tab may have used the last one.
            const fresh = await fetchDetail(quiz.id);
            if (!fresh.ok) {
                toast.error(quizError(fresh.result));
                return;
            }
            setLoad((current) => ({ ...current, quiz: fresh.quiz }));
            if (!canStart(fresh.quiz)) {
                toast.error(questionTotal(fresh.quiz) ? q.errors.ATTEMPTS_EXHAUSTED : q.errors.EMPTY_QUIZ);
                return;
            }
            const clock = await serverStart(`/api/quizzes?id=${quiz.id}`);
            const offset = clock.startedAtMs - clock.localStartMs; // server clock − local clock
            const begin = (nextPaper, action) => {
                prevSecondsRef.current = null;
                setAnnouncement('');
                submitLock.current = false;
                saveWarned.current = false;
                setQuestionnaireAvailable(false);
                setPaper(nextPaper);
                dispatch({ type: 'START', localStart: clock.localStartMs, ...action });
            };

            const started = await fetcher(`/api/quizzes/${quiz.id}/attempts`, { method: 'POST' });
            if (started.ok) {
                const attempt = normalizeAttempt(started.data?.attempt);
                if (!attempt || !attempt.questions.length) {
                    toast.error(q.errors.EMPTY_QUIZ);
                    return;
                }
                const expires = attempt.expiresAt ? Date.parse(attempt.expiresAt) : NaN;
                savedRef.current = Object.fromEntries(
                    Object.entries(attempt.answers).map(([index, value]) => [index, JSON.stringify(responseFor(attempt.questions[index], value))]),
                );
                begin(
                    { mode: 'attempt', attemptId: attempt.id, questions: attempt.questions },
                    {
                        total: attempt.questions.length,
                        answers: attempt.answers,
                        startedAt: null,
                        // The server owns the deadline; map it onto the local clock.
                        deadline: Number.isFinite(expires) ? expires - offset : localDeadline(clock.localStartMs, fresh.quiz.timeLimitMin),
                    },
                );
                return;
            }
            if (attemptRoutesMissing(started) && fresh.quiz.source === 'legacy') {
                begin(
                    { mode: 'legacy', attemptId: null, questions: fresh.quiz.questions },
                    {
                        total: fresh.quiz.questions.length,
                        startedAt: new Date(clock.startedAtMs).toISOString(),
                        deadline: localDeadline(clock.localStartMs, fresh.quiz.timeLimitMin),
                    },
                );
                return;
            }
            if (started.status !== 401) toast.error(quizError(started));
            if (started.error?.code === 'ATTEMPTS_EXHAUSTED') {
                const again = await fetchDetail(quiz.id);
                if (again.ok) setLoad((current) => ({ ...current, quiz: again.quiz }));
            }
        } finally {
            setStarting(false);
        }
    };

    // ---- Autosave (attempt flow only) ----------------------------------------
    // Debounced: one PUT per pause, carrying only the answers that changed.
    useEffect(() => {
        if (state.phase !== 'taking' || paper?.mode !== 'attempt') return undefined;
        const dirty = [];
        paper.questions.forEach((question, index) => {
            const response = responseFor(question, state.answers[index]);
            if (response && JSON.stringify(response) !== savedRef.current[index]) dirty.push(index);
        });
        if (!dirty.length) return undefined;
        const timer = setTimeout(async () => {
            const body = attemptAnswersPayload(paper.questions, state.answers, dirty);
            const result = await fetcher(`/api/quizzes/attempts/${paper.attemptId}/answers`, { method: 'PUT', body: { answers: body } });
            if (result.ok) {
                dirty.forEach((index) => {
                    savedRef.current[index] = JSON.stringify(responseFor(paper.questions[index], state.answers[index]));
                });
                return;
            }
            const code = result.error?.code;
            if (code === 'ATTEMPT_EXPIRED' || code === 'ATTEMPT_SUBMITTED') {
                submitRef.current?.(true);
                return;
            }
            if (result.status !== 401 && !saveWarned.current) {
                saveWarned.current = true;
                toast.error(q.saveFailed);
            }
        }, SAVE_DEBOUNCE_MS);
        return () => clearTimeout(timer);
    }, [state.answers, state.phase, paper, fetcher, toast]);

    // ---- Submit --------------------------------------------------------------
    const submit = useCallback(
        async (auto) => {
            const current = stateRef.current;
            const quiz = quizRef.current;
            const sheet = paperRef.current;
            if (!quiz || !sheet || submitLock.current || !['taking', 'submitError'].includes(current.phase)) return;
            submitLock.current = true;
            if (current.phase === 'submitError') dispatch({ type: 'RETRY_SUBMIT' });
            else dispatch({ type: 'SUBMIT', auto });
            const answers = current.phase === 'submitError' ? current.submittedAnswers : current.answers;
            const response = sheet.mode === 'attempt'
                ? await fetcher(`/api/quizzes/attempts/${sheet.attemptId}/submit`, {
                    method: 'POST',
                    body: { answers: attemptAnswersPayload(sheet.questions, answers) },
                })
                : await fetcher('/api/quizzes', {
                    method: 'POST',
                    body: { quizId: quiz.id, answers: answersPayload(answers, current.total), startedAt: current.startedAt },
                });
            const submittedAtLocal = now();
            const timeUp = sheet.mode === 'legacy' && !response.ok && response.status === 409 && response.data?.code === 'TIME_LIMIT_EXCEEDED';
            if (response.ok || timeUp) {
                let result;
                if (sheet.mode === 'attempt') {
                    const attempt = normalizeAttempt(response.data?.attempt);
                    result = {
                        ...toResult({ attempt: attempt?.result || {} }, { total: current.total, quiz }),
                        lateGraded: attempt?.result?.timedOut === true,
                        reviewRows: attempt ? attemptReview(attempt, answers) : [],
                    };
                } else {
                    const legacy = toResult(response.data, { total: current.total, quiz });
                    result = { ...legacy, reviewRows: buildReview(sheet.questions, answers, legacy.answerKey) };
                }
                // The attempt list carries the server's submittedAt; the clock is a fallback.
                const fresh = await fetchDetail(quiz.id);
                if (fresh.ok) setLoad((prev) => ({ ...prev, quiz: fresh.quiz }));
                const latest = fresh.ok ? fresh.quiz.attempts.filter((attempt) => attempt.submittedAt).pop() : null;
                dispatch({
                    type: 'RESULT',
                    result: {
                        ...result,
                        submittedAt: latest?.submittedAt || new Date(submittedAtLocal).toISOString(),
                        // Server times when the attempt list has them (a resumed attempt started earlier).
                        durationMs: latest?.startedAt && latest?.submittedAt
                            ? Math.max(0, Date.parse(latest.submittedAt) - Date.parse(latest.startedAt))
                            : Math.max(0, submittedAtLocal - (current.localStart ?? submittedAtLocal)),
                    },
                });
                submitLock.current = false;
                return;
            }
            submitLock.current = false;
            const code = response.error?.code || response.data?.code;
            if (response.status === 409 && code === 'ATTEMPTS_EXHAUSTED') {
                toast.error(q.errors.ATTEMPTS_EXHAUSTED);
                const fresh = await fetchDetail(quiz.id);
                if (fresh.ok) setLoad((prev) => ({ ...prev, quiz: fresh.quiz }));
                dispatch({ type: 'BACK_TO_INTRO' });
                return;
            }
            const message = quizError(response);
            if (!auto && current.phase !== 'submitError' && response.status !== 401) toast.error(message);
            dispatch({ type: 'SUBMIT_FAILED', error: message });
        },
        [fetcher, fetchDetail, now, toast],
    );
    useEffect(() => {
        submitRef.current = submit;
    }, [submit]);

    // ---- Clock ---------------------------------------------------------------
    const timed = state.deadline !== null && (state.phase === 'taking' || state.phase === 'submitting');
    const nowMs = useNow(timed, now);
    // Never show more time than the limit: the tick may predate the start.
    const seconds = state.deadline !== null ? secondsLeft(state.deadline, Math.max(nowMs, state.localStart ?? nowMs)) : null;

    useEffect(() => {
        if (state.phase !== 'taking' || seconds === null) return;
        const said = announcementFor(prevSecondsRef.current, seconds);
        prevSecondsRef.current = seconds;
        if (said) setAnnouncement(q.announceMinutes(said.minutes));
        if (seconds === 0) {
            setAnnouncement(q.announceTimeUp);
            submit(true);
        }
    }, [seconds, state.phase, submit]);

    // Questionnaire link on a pass (only when the learner can answer it now).
    const passed = state.phase === 'result' && state.result?.passed;
    useEffect(() => {
        if (!passed) return undefined;
        let alive = true;
        fetcher(`/api/courses/${course.id}/questionnaire`).then((result) => {
            if (alive && result.ok && result.data?.status === 'AVAILABLE') setQuestionnaireAvailable(true);
        });
        return () => {
            alive = false;
        };
    }, [passed, fetcher, course.id]);

    // Warn before a reload or tab close: the legacy flow cannot resume, and the
    // attempt flow may still have an unsaved answer in the debounce window.
    const unsent = state.phase === 'taking' || state.phase === 'submitting' || state.phase === 'submitError';
    useEffect(() => {
        if (!unsent) return undefined;
        const onBeforeUnload = (event) => {
            event.preventDefault();
            event.returnValue = q.leaveWarning;
            return q.leaveWarning;
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => window.removeEventListener('beforeunload', onBeforeUnload);
    }, [unsent]);

    // ---- Render --------------------------------------------------------------
    let body;
    if (load.status === 'loading') body = <LoadingSkeleton />;
    else if (load.status === 'error') {
        body = (
            <div className="flex flex-col gap-6">
                <Breadcrumb items={[{ label: course.title || q.backToCourse, href: `/courses/${course.id}` }]} />
                <ErrorState title={q.loadError} message={load.error} onRetry={retryLoad} retryLabel={q.retry} />
            </div>
        );
    } else if (load.status === 'empty') {
        body = (
            <div className="flex flex-col gap-6">
                <Breadcrumb items={[{ label: course.title || q.backToCourse, href: `/courses/${course.id}` }]} />
                <h1 className="m-0 text-h3 text-ink sm:text-h2">{q.pageTitle}</h1>
                <EmptyState
                    icon={ClipboardList}
                    title={q.noQuizzes}
                    className={cx(CARD, 'py-14')}
                    action={
                        <Link href={`/courses/${course.id}`} className={buttonClasses({ variant: 'secondary', pill: true })}>
                            {q.backToCourse}
                        </Link>
                    }
                />
            </div>
        );
    } else if (load.status === 'pick') body = <QuizPicker course={course} quizzes={load.list} />;
    // ?attempt= opens that past attempt's read-only report instead of the launch screen.
    else if (state.phase === 'intro' && attemptId) body = <QuizReport key={attemptId} course={course} quiz={load.quiz} attemptId={attemptId} fetcher={fetcher} headingRef={headingRef} />;
    else if (state.phase === 'intro') body = <QuizIntro course={course} quiz={load.quiz} starting={starting} onStart={start} headingRef={headingRef} />;
    else if (state.phase === 'result') {
        body = (
            <QuizResult
                course={course}
                quiz={load.quiz}
                state={state}
                questionnaireAvailable={questionnaireAvailable}
                onRetry={() => dispatch({ type: 'BACK_TO_INTRO' })}
                headingRef={headingRef}
            />
        );
    } else if (state.phase === 'submitError') {
        body = (
            <div className="flex flex-col gap-6">
                <h1 className="m-0 text-h3 text-ink sm:text-h2">{load.quiz.title || q.pageTitle}</h1>
                <ErrorState title={q.submitFailedTitle} message={state.error} onRetry={() => submit(true)} retryLabel={q.submitRetry} />
            </div>
        );
    } else {
        body = (
            <QuizTaking
                quiz={load.quiz}
                questions={paper?.questions || load.quiz.questions}
                state={state}
                seconds={seconds}
                announcement={announcement}
                onSelect={(value) => dispatch({ type: 'SELECT', index: state.index, value })}
                onToggleFlag={() => dispatch({ type: 'TOGGLE_FLAG', index: state.index })}
                onGoto={(index) => dispatch({ type: 'GOTO', index })}
                onPrev={() => dispatch({ type: 'PREV' })}
                onNext={() => dispatch({ type: 'NEXT' })}
                onSubmit={() => dispatch({ type: 'OPEN_CONFIRM' })}
            />
        );
    }

    const blank = unansweredIndexes(state);
    const remaining = seconds;
    const details = [];
    if (blank.length) details.push({ label: q.rowUnanswered, value: q.unansweredList(unansweredLabels(state, q.flaggedSuffix)) });
    if (remaining !== null) details.push({ label: q.rowTimeLeft, value: q.durationLong(Math.floor(remaining / 60), remaining % 60) });
    if (load.quiz) {
        const used = load.quiz.attempts.filter((attempt) => attempt.submittedAt).length + 1;
        details.push({ label: q.rowAttempt, value: q.attemptOf(used, load.quiz.maxAttempts) });
    }

    return (
        <div className={PAGE}>
            <div className={cx(CONTAINER, 'pb-16 pt-6 sm:pt-10')}>{body}</div>
            <ConfirmDialog
                open={state.phase === 'taking' && state.confirmOpen}
                onCancel={() => dispatch({ type: 'CLOSE_CONFIRM' })}
                onConfirm={() => submit(false)}
                title={blank.length ? q.confirmTitleUnanswered(blank.length) : q.confirmTitleAll(state.total)}
                icon={TriangleAlert}
                details={details}
                warning={blank.length ? q.confirmWarningBlank : q.confirmWarning}
                cancelLabel={q.keepGoing}
                confirmLabel={q.submitNow}
            />
        </div>
    );
}

