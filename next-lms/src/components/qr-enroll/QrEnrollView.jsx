'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Award, BookOpen, CalendarDays, Check, Clock, Gift, LogIn, QrCode, TriangleAlert, UserRound } from 'lucide-react';
import { Button, CourseCard, RadioGroup, buttonClasses, formatMinutes, formatThaiDate, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/client/apiFetch';
import { cx } from '@/components/ui/cx';
import RetryError from '@/components/catalog/RetryError';
import { CONTAINER } from '@/components/catalog/layoutClasses';
import { q } from './strings';

/** A redirect from the API is followed only when it is a path on this site. */
export function safeRedirect(value, fallback) {
    const path = typeof value === 'string' ? value : '';
    return path.startsWith('/') && !path.startsWith('//') && !path.includes('\\') ? path : fallback;
}

/**
 * POST /api/enroll/qr result → what the page does (docs/specs/phase2-learner.md):
 *   go      → navigate (success, or already enrolled)
 *   expired → show L6.3 (INVALID_QR_TOKEN)
 *   toast   → stay and show the backend's Thai message (round full, closed, …)
 */
export function qrOutcome(result, courseId) {
    const courseHref = `/courses/${Number(courseId)}`;
    if (result?.ok) return { kind: 'go', href: safeRedirect(result.data?.redirectTo, courseHref) };
    const code = result?.error?.code;
    if (code === 'INVALID_QR_TOKEN') return { kind: 'expired' };
    if (code === 'ALREADY_ENROLLED') return { kind: 'go', href: courseHref };
    if (code === 'ROUND_REQUIRED') return { kind: 'rounds', rounds: roundsFromError(result.data?.rounds), message: result.error.message };
    return { kind: 'toast', message: result?.error?.message || q.enrolFailed };
}

/** 409 ROUND_REQUIRED rounds {id,name,startAt,endAt,available} → the shape RoundChoice draws. */
export function roundsFromError(rounds) {
    return (Array.isArray(rounds) ? rounds : []).map((r) => ({ id: r.id, name: r.name, startAt: r.startAt, endAt: r.endAt, availability: r.available ? 'open' : 'closed' }));
}

/**
 * "ยืนยันลงทะเบียน" → POST /api/enroll/qr {token} (round and legacy section
 * tokens) or {token, cohortId} (a course-level token, once the learner chose a
 * round). The server answers 409 ROUND_REQUIRED with the rounds when it still
 * needs one; the page then shows them and the learner confirms again.
 */
function ConfirmButton({ token, courseId, roundId = null, needsRound = false, onMissingRound, onRoundRequired, onExpired }) {
    const router = useRouter();
    const toast = useToast();
    const [pending, setPending] = useState(false);
    const confirm = async () => {
        if (pending) return;
        if (needsRound && !roundId) {
            onMissingRound?.();
            return;
        }
        setPending(true);
        const result = await apiFetch('/api/enroll/qr', { method: 'POST', body: needsRound ? { token, cohortId: Number(roundId) } : { token } });
        const outcome = qrOutcome(result, courseId);
        if (outcome.kind === 'go') {
            router.push(outcome.href);
            return;
        }
        setPending(false);
        if (outcome.kind === 'expired') onExpired();
        else if (outcome.kind === 'rounds') onRoundRequired(outcome.rounds, outcome.message);
        else toast.error(outcome.message);
    };
    return (
        <Button size="lg" pill leadingIcon={Check} loading={pending} onClick={confirm}>
            {q.confirm}
        </Button>
    );
}

/** Login / register links that come back to this confirm page. */
export function returnHref(base, token) {
    return `${base}?${new URLSearchParams({ next: `/enroll/qr/confirm?${new URLSearchParams({ t: token })}` })}`;
}

/** L6.1 signed in · L6.2 visitor · L6.3 expired or invalid QR. */
export default function QrEnrollView({ data, userName }) {
    const [expired, setExpired] = useState(false);
    return (
        <div className="min-h-[calc(100dvh-68px)] bg-canvas">
            <div className={cx(CONTAINER, 'flex flex-col items-center gap-5 pb-16 pt-8 sm:pb-[88px] sm:pt-12')}>
                {data.state === 'ok' && !expired ? (
                    <Confirm data={data} userName={userName} onExpired={() => setExpired(true)} />
                ) : data.state === 'error' ? <LoadError /> : <Expired />}
            </div>
        </div>
    );
}

/** Rounds of a course-level QR: open ones can be chosen, the rest show why not. */
function RoundChoice({ rounds, value, onChange, error }) {
    const options = rounds.map((r) => {
        const when = q.round('', r.startAt ? formatThaiDate(r.startAt) : '', r.endAt ? formatThaiDate(r.endAt) : '');
        const left = r.maxLearners ? Math.max(0, Number(r.maxLearners) - Number(r.seatsTaken || 0)) : null;
        const notes = r.availability === 'open' ? [left !== null ? q.seatsLeft(left) : '', r.approval ? q.needsApproval : ''] : [q.roundState[r.availability] || ''];
        return {
            value: String(r.id),
            disabled: r.availability !== 'open',
            label: (
                <span className="flex min-w-0 flex-col">
                    <span className="font-medium text-ink [overflow-wrap:anywhere]">{r.name}</span>
                    <span className="text-body-sm text-ink-2">{[when, ...notes].filter(Boolean).join(' · ')}</span>
                </span>
            ),
        };
    });
    return <RadioGroup label={q.pickRound} required options={options} value={value} onChange={onChange} error={error} />;
}

function Confirm({ data, userName, onExpired }) {
    const toast = useToast();
    const { course, round, token } = data;
    // The rounds can change under the learner: a 409 ROUND_REQUIRED replaces this list.
    const [rounds, setRounds] = useState(Array.isArray(data.rounds) ? data.rounds : []);
    const needsRound = !round && rounds.length > 0;
    const open = rounds.filter((r) => r.availability === 'open');
    // One open round: preselected but still shown; several: the learner picks (nothing is assumed).
    const [roundId, setRoundId] = useState(open.length === 1 ? String(open[0].id) : '');
    const [roundError, setRoundError] = useState('');
    const onRoundRequired = (next, message) => {
        const nextOpen = next.filter((r) => r.availability === 'open');
        setRounds(next);
        setRoundId(nextOpen.length === 1 ? String(nextOpen[0].id) : '');
        setRoundError('');
        toast.error(message || q.pickRoundFirst);
    };
    const duration = formatMinutes(course.estimatedMinutes);
    const card = { id: course.id, title: course.title, category: course.category ? { name: course.category } : null, coverUrl: course.coverUrl, estimatedMinutes: course.estimatedMinutes, free: true };
    return (
        <>
            <p className="m-0 inline-flex items-center gap-2 text-body-sm font-medium text-brand-strong">
                <QrCode aria-hidden="true" size={16} />
                {q.viaQr}
            </p>
            <section aria-labelledby="qr-title" className="grid w-full max-w-[880px] items-center gap-6 rounded-panel border border-line bg-surface p-4 sm:p-6 md:grid-cols-[320px_minmax(0,1fr)] md:gap-8">
                <div className="min-w-0">
                    <CourseCard course={card} />
                </div>
                <div className="flex min-w-0 flex-col gap-5">
                    {userName ? (
                        <>
                            <h1 id="qr-title" className="m-0 break-words text-h2 text-ink">
                                {course.title}
                            </h1>
                            <ul className="m-0 flex list-none flex-col gap-3 p-0 text-body text-ink">
                                <Fact icon={Gift}>{q.free}</Fact>
                                {duration ? <Fact icon={Clock}>{duration}</Fact> : null}
                                {course.hasCertificate ? <Fact icon={Award}>{q.certificate}</Fact> : null}
                                {round ? <Fact icon={CalendarDays}>{q.round(round.name, round.startAt ? formatThaiDate(round.startAt) : '', round.endAt ? formatThaiDate(round.endAt) : '')}</Fact> : null}
                                <Fact icon={UserRound}>{q.asUser(userName)}</Fact>
                            </ul>
                            {needsRound ? (
                                open.length ? (
                                    <RoundChoice
                                        rounds={rounds}
                                        value={roundId}
                                        onChange={(v) => {
                                            setRoundId(v);
                                            setRoundError('');
                                        }}
                                        error={roundError || undefined}
                                    />
                                ) : (
                                    <p role="status" className="m-0 rounded-panel border border-line bg-subtle px-4 py-3 text-body text-ink-2">
                                        {q.noRoundOpen}
                                    </p>
                                )
                            ) : null}
                            <div className="flex flex-wrap gap-3">
                                {needsRound && !open.length ? null : (
                                    <ConfirmButton token={token} courseId={course.id} roundId={roundId} needsRound={needsRound} onMissingRound={() => setRoundError(q.pickRoundFirst)} onRoundRequired={onRoundRequired} onExpired={onExpired} />
                                )}
                                <Link href={`/courses/${course.id}`} className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>
                                    {q.cancel}
                                </Link>
                            </div>
                        </>
                    ) : (
                        <>
                            <h1 id="qr-title" className="m-0 text-h2 text-ink">
                                {q.loginTitle}
                            </h1>
                            <div className="flex flex-col gap-1">
                                <p className="m-0 break-words text-body font-semibold text-ink">{course.title}</p>
                                <p className="m-0 text-body-sm text-ink-2">{[duration, q.freeShort].filter(Boolean).join(' · ')}</p>
                            </div>
                            <div className="flex flex-wrap gap-3">
                                <Link href={returnHref('/login', token)} className={buttonClasses({ variant: 'primary', size: 'lg', pill: true })}>
                                    <LogIn aria-hidden="true" size={18} />
                                    {q.login}
                                </Link>
                                <Link href={returnHref('/register', token)} className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>
                                    {q.register}
                                </Link>
                            </div>
                        </>
                    )}
                </div>
            </section>
        </>
    );
}

function Fact({ icon: Icon, children }) {
    return (
        <li className="flex items-start gap-3">
            <Icon aria-hidden="true" size={18} className="mt-0.5 shrink-0 text-ink-icon" />
            <span className="min-w-0 break-words">{children}</span>
        </li>
    );
}

function Expired() {
    return (
        <section aria-labelledby="qr-expired" className="flex w-full max-w-[480px] flex-col items-center gap-4 rounded-panel border border-line bg-surface px-6 py-10 text-center">
            <span aria-hidden="true" className="inline-flex size-14 items-center justify-center rounded-pill bg-danger-soft">
                <TriangleAlert size={26} className="text-danger" />
            </span>
            <h1 id="qr-expired" className="m-0 text-h3 text-ink">
                {q.expired}
            </h1>
            <Link href="/courses" className={buttonClasses({ variant: 'primary', size: 'md', pill: true })}>
                <BookOpen aria-hidden="true" size={16} />
                {q.browse}
            </Link>
        </section>
    );
}

function LoadError() {
    return (
        <div className="w-full max-w-[640px]">
            <RetryError title={q.error} retryLabel={q.retry} />
        </div>
    );
}
