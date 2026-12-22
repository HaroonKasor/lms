'use client';

import { useEffect, useReducer, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, CircleAlert, CircleCheck, Clock, ListChecks, RotateCcw, TrendingUp, TriangleAlert, User } from 'lucide-react';
import { Button, ConfirmDialog, CourseCard, EmptyState, ErrorState, Field, Input, LEVEL_LABELS, Modal, buttonClasses, formatMinutes, useToast } from '@/components/ui';
import { cx, colorTransition, focusRing } from '@/components/ui/cx';
import { BRAND_TEXT_BUTTON, CONTAINER } from '@/components/catalog/layoutClasses';
import { apiFetch } from '@/lib/client/apiFetch';
import { saveUser } from '@/lib/auth';
import { answeredCount, answersPayload, assessmentReducer, initialState, skillRows } from './machine';
import { a } from './strings';

/** Coded or legacy API error → Thai text the person can act on. */
export function flowError(result) {
    const code = result?.error?.code;
    const message = result?.error?.message;
    if (a.errors[code]) return a.errors[code];
    if (a.errors[message]) return a.errors[message];
    return result?.status >= 500 || !result?.status ? a.errors.INTERNAL_ERROR : message || a.errors.INTERNAL_ERROR;
}

/** Login API failure → Thai text (backend text here is English, ui rules §7). */
export function loginError(result) {
    if (result.status === 401) return a.loginFailed;
    if (result.status === 403 && result.error?.code === 'EMAIL_NOT_VERIFIED') return a.loginUnverified;
    if (result.status === 429) return a.loginRateLimited;
    if (result.status === 400) return a.loginRequired;
    return result.error?.message && /[฀-๿]/.test(result.error.message) ? result.error.message : a.errors.INTERNAL_ERROR;
}

/**
 * Skills assessment (B8.1–B8.4). Anyone can take it; the server scores it.
 * Signed in: finishing calls POST /results (scores and saves). Anonymous:
 * POST /score shows the result; "บันทึกผล" opens a sign-in box on this page so
 * the in-memory answers survive, then POST /results saves them.
 */
export default function AssessmentApp({ assessment, cards, paths, signedIn: signedInProp }) {
    const toast = useToast();
    const [state, dispatch] = useReducer(assessmentReducer, initialState);
    const [signedIn, setSignedIn] = useState(signedInProp);
    const [saveOpen, setSaveOpen] = useState(false);
    const questions = assessment.questions;
    const base = `/api/assessments/${encodeURIComponent(assessment.slug)}`;

    const submit = async (answers) => {
        const body = { answers: answersPayload(answers, questions) };
        if (signedIn) {
            const saved = await apiFetch(`${base}/results`, { method: 'POST', body });
            if (saved.ok) return dispatch({ type: 'SCORED', result: saved.data, saved: true });
            if (saved.status !== 401) return dispatch({ type: 'FAILED', error: flowError(saved) });
            setSignedIn(false); // session ended mid-test: show the result unsaved
        }
        const scored = await apiFetch(`${base}/score`, { method: 'POST', body });
        if (scored.ok) dispatch({ type: 'SCORED', result: scored.data, saved: false });
        else dispatch({ type: 'FAILED', error: flowError(scored) });
    };

    // Warn before a reload or tab close throws the answers away.
    const inProgress = state.step === 'question' && answeredCount(state) > 0;
    useEffect(() => {
        if (!inProgress) return undefined;
        const onBeforeUnload = (event) => {
            event.preventDefault();
            event.returnValue = '';
        };
        window.addEventListener('beforeunload', onBeforeUnload);
        return () => window.removeEventListener('beforeunload', onBeforeUnload);
    }, [inProgress]);

    const next = () => {
        dispatch({ type: 'NEXT' });
        if (state.index >= state.total - 1) submit(state.answers);
    };
    const skip = () => {
        const questionId = questions[state.index].id;
        dispatch({ type: 'SKIP', questionId });
        if (state.index >= state.total - 1) {
            const answers = { ...state.answers };
            delete answers[questionId];
            submit(answers);
        }
    };
    const retry = () => {
        dispatch({ type: 'RETRY' });
        submit(state.answers);
    };

    const saveAfterLogin = async () => {
        dispatch({ type: 'SAVE_START' });
        const saved = await apiFetch(`${base}/results`, { method: 'POST', body: { answers: answersPayload(state.answers, questions) } });
        if (saved.ok) {
            dispatch({ type: 'SAVED', result: saved.data });
            setSaveOpen(false);
            toast.success(a.savedToast);
            // No router.refresh(): signing in swaps PublicShell for LearnerShell on the
            // server, which remounts this subtree and would drop the result on screen.
            // The header catches up on the next navigation.
            return;
        }
        dispatch({ type: 'SAVE_FAILED' });
        toast.error(saved.status === 401 ? a.loginFailed : a.saveFailed);
    };

    if (!questions.length) {
        return (
            <div className={cx(CONTAINER, 'py-10')}>
                <EmptyState icon={ListChecks} title={a.noQuestions} className="rounded-control border border-line py-14" />
            </div>
        );
    }

    if (state.step === 'intro') return <Intro assessment={assessment} onStart={() => dispatch({ type: 'START', total: questions.length })} />;

    if (state.step === 'question') {
        return (
            <>
                <Question
                    question={questions[state.index]}
                    index={state.index}
                    total={state.total}
                    skill={assessment.skills.find((skill) => skill.id === questions[state.index].skillId)}
                    selected={state.answers[questions[state.index].id]}
                    onSelect={(optionId) => dispatch({ type: 'SELECT', questionId: questions[state.index].id, optionId })}
                    onNext={next}
                    onSkip={skip}
                    onBack={() => dispatch({ type: 'BACK' })}
                    onQuit={() => (answeredCount(state) || state.index > 0 ? dispatch({ type: 'ASK_QUIT' }) : dispatch({ type: 'QUIT' }))}
                />
                <ConfirmDialog
                    open={state.quitOpen}
                    onCancel={() => dispatch({ type: 'CANCEL_QUIT' })}
                    onConfirm={() => dispatch({ type: 'QUIT' })}
                    title={a.quitTitle}
                    icon={TriangleAlert}
                    cancelLabel={a.keepGoing}
                    confirmLabel={a.quit}
                >
                    <p className="m-0 text-body text-ink-2">{a.quitBody(answeredCount(state), state.total)}</p>
                </ConfirmDialog>
            </>
        );
    }

    if (state.step === 'submitting') {
        return (
            <div className={cx(CONTAINER, 'flex min-h-[50vh] items-center justify-center py-16')}>
                <p role="status" className="m-0 inline-flex items-center gap-3 text-body-lg text-ink-2">
                    <span aria-hidden="true" className="size-5 animate-spin rounded-pill border-2 border-brand-tint border-t-brand motion-reduce:animate-none" />
                    {a.scoring}
                </p>
            </div>
        );
    }

    if (state.step === 'failed') {
        return (
            <div className={cx(CONTAINER, 'py-10')}>
                <ErrorState title={a.scoreError} message={state.error} onRetry={retry} retryLabel={a.retry} />
            </div>
        );
    }

    return (
        <>
            <Result
                assessment={assessment}
                result={state.result}
                saved={state.saved}
                cards={cards}
                paths={paths}
                onSave={() => setSaveOpen(true)}
                onRetake={() => dispatch({ type: 'RESTART' })}
            />
            <SaveDialog
                open={saveOpen}
                saving={state.saving}
                onClose={() => setSaveOpen(false)}
                onSignedIn={(user) => {
                    saveUser(user); // legacy pages read the signed-in user from here (no answers are stored)
                    setSignedIn(true);
                    saveAfterLogin();
                }}
            />
        </>
    );
}

/** B8.1 (446:14096). */
function Intro({ assessment, onStart }) {
    const sample = [80, 55, 30, 18];
    const sampleLevel = ['advanced', 'intermediate', 'beginner', 'beginner'];
    return (
        <section aria-labelledby="assessment-title" className={cx(CONTAINER, 'grid items-center gap-10 py-10 sm:py-16 lg:grid-cols-[minmax(0,1fr)_480px] lg:gap-16 lg:py-24')}>
            <div className="flex min-w-0 flex-col gap-6">
                <span className="inline-flex w-fit rounded-pill bg-brand-soft px-2.5 py-[3px] text-caption font-medium text-brand-strong">{assessment.title || a.tag}</span>
                <h1 id="assessment-title" className="m-0 text-[32px] font-semibold leading-[48px] text-ink sm:text-[48px] sm:leading-[72px]">
                    {a.introTitle[0]}
                    <br />
                    {a.introTitle[1]}
                </h1>
                <ul className="m-0 flex list-none flex-col gap-3 p-0 text-body-lg text-ink">
                    <li className="flex items-center gap-3">
                        <Clock aria-hidden="true" size={18} className="shrink-0 text-brand" />
                        {a.introLength(assessment.questions.length, assessment.estimatedMinutes)}
                    </li>
                    <li className="flex items-center gap-3">
                        <User aria-hidden="true" size={18} className="shrink-0 text-brand" />
                        {a.introNoLogin}
                    </li>
                    <li className="flex items-center gap-3">
                        <TrendingUp aria-hidden="true" size={18} className="shrink-0 text-brand" />
                        {a.introOutcome}
                    </li>
                </ul>
                <Button size="lg" pill onClick={onStart} className="w-fit max-sm:w-full">
                    {a.startTest}
                </Button>
            </div>
            <figure aria-label={a.sampleTitle} className="m-0 flex flex-col gap-4 rounded-control border border-line bg-surface p-5 shadow-elev-md sm:p-6">
                <figcaption className="text-body font-semibold text-ink">{a.sampleTitle}</figcaption>
                {assessment.skills.slice(0, 4).map((skill, i) => (
                    <div key={skill.id} aria-hidden="true" className="flex flex-col gap-2">
                        <div className="flex items-center justify-between gap-3 text-body-sm">
                            <span className="truncate text-ink">{skill.name}</span>
                            <span className="shrink-0 font-medium text-brand-strong">{a.levels[sampleLevel[i]]}</span>
                        </div>
                        <span className="block h-2 overflow-hidden rounded-pill bg-muted">
                            <span className="block h-full rounded-pill bg-brand" style={{ width: `${sample[i]}%` }} />
                        </span>
                    </div>
                ))}
            </figure>
        </section>
    );
}

/** B8.2 (446:14181): one question at a time, native radios drawn as cards. */
function Question({ question, index, total, skill, selected, onSelect, onNext, onSkip, onBack, onQuit }) {
    const headingRef = useRef(null);
    const last = index === total - 1;
    const pct = Math.round(((index + 1) / total) * 100);
    useEffect(() => {
        headingRef.current?.focus();
    }, [question.id]);

    return (
        <div className="flex flex-col">
            <div className="border-b border-line-subtle">
                <div className={cx(CONTAINER, 'flex items-center gap-4 py-3 sm:gap-5 sm:py-5')}>
                    <p className="m-0 shrink-0 text-body font-semibold text-ink tabular-nums">{a.questionOf(index + 1, total)}</p>
                    <span role="progressbar" aria-label={a.progressLabel} aria-valuemin={0} aria-valuemax={total} aria-valuenow={index + 1} className="block h-2 min-w-0 flex-1 overflow-hidden rounded-pill bg-muted">
                        <span className="block h-full bg-brand transition-[width] duration-300 motion-reduce:transition-none" style={{ width: `${pct}%` }} />
                    </span>
                    <button type="button" onClick={onQuit} className={cx(BRAND_TEXT_BUTTON, 'px-2 max-sm:text-body')}>
                        {a.quit}
                    </button>
                </div>
            </div>
            <div className={cx(CONTAINER, 'flex justify-center pb-16 pt-8 sm:pb-[72px] sm:pt-14')}>
                <div className="flex w-full max-w-[720px] flex-col gap-6">
                    {skill ? <span className="inline-flex w-fit rounded-pill bg-brand-soft px-2.5 py-[3px] text-caption font-medium text-brand-strong">{skill.name}</span> : null}
                    <h1 ref={headingRef} id={`q-${question.id}`} tabIndex={-1} className="m-0 break-words text-h2 text-ink outline-none sm:text-h1">
                        {question.text}
                    </h1>
                    <div role="radiogroup" aria-labelledby={`q-${question.id}`} className="flex flex-col gap-3 sm:gap-4">
                        {question.options.map((option, i) => {
                            const checked = selected === option.id;
                            return (
                                <label
                                    key={option.id}
                                    className={cx(
                                        'flex cursor-pointer items-center gap-3.5 rounded-control-sm px-4 py-4 sm:px-5 sm:py-[18px]',
                                        colorTransition,
                                        'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus has-[:focus-visible]:outline-solid',
                                        checked ? 'border-2 border-brand bg-brand-soft' : 'border border-line-strong bg-surface ui-hover:border-ink-3',
                                    )}
                                >
                                    <span className="relative inline-flex size-[22px] shrink-0">
                                        <input
                                            type="radio"
                                            name={`question-${question.id}`}
                                            value={option.id}
                                            checked={checked}
                                            onChange={() => onSelect(option.id)}
                                            className={cx(
                                                'peer m-0 size-[22px] cursor-pointer appearance-none rounded-pill border-2 bg-surface outline-none',
                                                checked ? 'border-brand' : 'border-line-strong',
                                            )}
                                        />
                                        <span aria-hidden="true" className="pointer-events-none absolute inset-0 m-auto hidden size-2.5 rounded-pill bg-brand peer-checked:block" />
                                    </span>
                                    <span aria-hidden="true" className="shrink-0 text-body font-semibold text-ink-2">
                                        {a.optionLetter(i)}
                                    </span>
                                    <span className="min-w-0 break-words text-body-lg text-ink">{option.text}</span>
                                </label>
                            );
                        })}
                    </div>
                    <div className="flex flex-col-reverse gap-2 pt-1 sm:flex-row sm:items-center sm:gap-3">
                        <button type="button" onClick={onSkip} className={cx(BRAND_TEXT_BUTTON, 'self-center sm:self-auto')}>
                            {a.skip}
                        </button>
                        <div className="hidden flex-1 sm:block" />
                        <div className="flex gap-3 max-sm:[&>*]:flex-1">
                            {index > 0 ? (
                                <Button variant="secondary" size="lg" pill leadingIcon={ArrowLeft} onClick={onBack}>
                                    {a.back}
                                </Button>
                            ) : null}
                            <Button size="lg" pill trailingIcon={ArrowRight} onClick={onNext} disabled={selected === undefined}>
                                {last ? a.finish : a.next}
                            </Button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}

/** B8.3 (446:14252). */
function Result({ assessment, result, saved, cards, paths, onSave, onRetake }) {
    const rows = skillRows(result?.skillScores, assessment.skills);
    const path = result?.recommendation?.path || null;
    const pathInfo = path ? paths.find((item) => item.id === Number(path.id)) : null;
    const cardsById = new Map(cards.map((card) => [card.id, card]));
    const courses = (result?.recommendation?.courses || []).map(
        (course) => cardsById.get(Number(course.id)) || { id: Number(course.id), title: course.title, level: course.level, estimatedMinutes: course.estimatedMinutes, coverUrl: null, category: null, enrollmentCount: 0 },
    );

    return (
        <div className={cx(CONTAINER, 'flex flex-col gap-8 pb-16 pt-8 sm:gap-10 sm:pb-[88px] sm:pt-14')}>
            <div className="flex flex-col gap-6">
                <h1 className="m-0 text-[32px] font-semibold leading-[48px] text-ink sm:text-[48px] sm:leading-[72px]">{a.resultTitle}</h1>
                {saved ? (
                    <p role="status" className="m-0 inline-flex w-fit items-center gap-2 rounded-control-sm bg-success-soft px-3 py-2 text-body text-success-ink">
                        <CircleCheck aria-hidden="true" size={16} className="shrink-0 text-success" />
                        {a.saved}
                    </p>
                ) : (
                    <p className="m-0 inline-flex w-fit flex-wrap items-center gap-x-2 gap-y-1 rounded-control-sm bg-warn-soft px-3 py-2 text-body text-ink">
                        <CircleAlert aria-hidden="true" size={16} className="shrink-0 text-warn-icon" />
                        {a.notSaved}
                        <button type="button" onClick={onSave} className={cx('cursor-pointer rounded-tag font-medium text-brand-strong underline underline-offset-4', focusRing, 'ui-hover:text-ink')}>
                            {a.loginToSave}
                        </button>
                    </p>
                )}
            </div>

            <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,384px)_minmax(0,1fr)] lg:gap-[136px]">
                <section aria-labelledby="result-skills" className="flex flex-col gap-5">
                    <h2 id="result-skills" className="m-0 text-h4 text-ink">
                        {a.skillsTitle}
                    </h2>
                    <ul className="m-0 flex list-none flex-col gap-5 p-0">
                        {rows.map((row) => (
                            <li key={row.id} className="flex flex-col gap-2">
                                <div className="flex items-center justify-between gap-3 text-body-sm">
                                    <span className="min-w-0 break-words text-ink">{row.name}</span>
                                    <span className="shrink-0 font-medium text-brand-strong">{a.levels[row.level] || row.level}</span>
                                </div>
                                <span role="img" aria-label={a.skillPercent(row.name, row.percent)} className="block h-2 overflow-hidden rounded-pill bg-muted">
                                    <span className="block h-full rounded-pill bg-brand" style={{ width: `${row.percent}%` }} />
                                </span>
                            </li>
                        ))}
                    </ul>
                </section>

                <section aria-label={path ? a.recommendedPath : a.retake} className="flex w-full flex-col gap-4 rounded-control border border-line bg-surface p-5 sm:p-6 lg:mt-12 lg:max-w-[440px] lg:justify-self-end">
                    {path ? (
                        <>
                            <span className="inline-flex w-fit rounded-pill bg-brand-soft px-2.5 py-[3px] text-caption font-medium text-brand-strong">{a.recommendedPath}</span>
                            <p className="m-0 break-words text-h3 text-ink">{path.title}</p>
                            {a.pathMeta(pathInfo?.courseCount, formatMinutes(pathInfo?.estimatedMinutes), LEVEL_LABELS[path.level]) ? (
                                <p className="m-0 text-body-sm text-ink-2">{a.pathMeta(pathInfo?.courseCount, formatMinutes(pathInfo?.estimatedMinutes), LEVEL_LABELS[path.level])}</p>
                            ) : null}
                        </>
                    ) : null}
                    <div className="flex flex-wrap gap-3 pt-1">
                        <Link href={path ? `/paths/${Number(path.id)}` : '/paths'} className={buttonClasses({ variant: 'primary', size: 'lg', pill: true })}>
                            {path ? a.startPath : a.seeAllPaths}
                        </Link>
                        <Button variant="secondary" size="lg" pill leadingIcon={RotateCcw} onClick={onRetake}>
                            {a.retake}
                        </Button>
                    </div>
                </section>
            </div>

            {courses.length ? (
                <section aria-labelledby="result-courses" className="flex flex-col gap-5">
                    <h2 id="result-courses" className="m-0 text-h3 text-ink">
                        {a.coursesFirst(courses.length)}
                    </h2>
                    <ul className="m-0 grid list-none grid-cols-1 gap-7 p-0 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                        {courses.map((course) => (
                            <li key={course.id} className="min-w-0">
                                <CourseCard course={course} className="h-full" />
                            </li>
                        ))}
                    </ul>
                </section>
            ) : null}
        </div>
    );
}

/**
 * B8.4 (446:14515): sign in without leaving the page, so the answers kept in
 * memory can be saved. Google sign-in is not offered here: it leaves the page
 * and the answers would be lost (see report).
 */
function SaveDialog({ open, saving, onClose, onSignedIn }) {
    const toast = useToast();
    const [form, setForm] = useState(false);
    const [username, setUsername] = useState('');
    const [password, setPassword] = useState('');
    const [busy, setBusy] = useState(false);
    const userRef = useRef(null);

    const close = () => {
        setForm(false);
        setPassword('');
        onClose();
    };

    const submit = async (event) => {
        event.preventDefault();
        if (!username.trim() || !password) {
            toast.error(a.loginRequired);
            return;
        }
        setBusy(true);
        const result = await apiFetch('/api/auth/login', { method: 'POST', body: { username: username.trim(), password, rememberMe: false } });
        setBusy(false);
        if (!result.ok || !result.data?.success) {
            toast.error(loginError(result));
            return;
        }
        setPassword('');
        onSignedIn(result.data.user);
    };

    return (
        <Modal open={open} onClose={close} title={a.saveTitle} size="sm" dismissible={!busy && !saving} initialFocusRef={form ? userRef : undefined}>
            {form ? (
                <form onSubmit={submit} className="flex flex-col gap-4 pb-1">
                    <Field label={a.username} required>
                        <Input ref={userRef} autoComplete="username" maxLength={255} value={username} onChange={(event) => setUsername(event.target.value)} />
                    </Field>
                    <Field label={a.password} required>
                        <Input type="password" autoComplete="current-password" maxLength={200} value={password} onChange={(event) => setPassword(event.target.value)} />
                    </Field>
                    <Button type="submit" size="lg" pill block loading={busy || saving}>
                        {a.loginAndSave}
                    </Button>
                    <button type="button" onClick={close} disabled={busy || saving} className={cx(BRAND_TEXT_BUTTON, 'w-full')}>
                        {a.dontSave}
                    </button>
                </form>
            ) : (
                <div className="flex flex-col gap-3 pb-1">
                    <Button size="lg" pill block onClick={() => setForm(true)}>
                        {a.loginWithEmail}
                    </Button>
                    <button type="button" onClick={close} className={cx(BRAND_TEXT_BUTTON, 'w-full')}>
                        {a.dontSave}
                    </button>
                </div>
            )}
        </Modal>
    );
}
