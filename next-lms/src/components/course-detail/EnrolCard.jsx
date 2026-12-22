'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import {
    ArrowRight,
    Award,
    Ban,
    Calendar,
    CalendarClock,
    Captions,
    Hourglass,
    Info,
    Layers,
    ListChecks,
    Lock,
    RotateCcw,
    Sparkles,
    TriangleAlert,
    Users,
} from 'lucide-react';
import { Button, ConfirmDialog, ErrorState, Field, ProgressBar, Select, buttonClasses, cx, useToast } from '@/components/ui';
import Cover from '@/components/ui/Cover';
import { focusRing, touchTarget } from '@/components/ui/cx';
import { apiFetch } from '@/lib/client/apiFetch';
import { cancelFailure, enrolFailure } from './errors';
import { duration, thaiDate, thaiRange } from './format';
import LoginModal from './LoginModal';
import { courseReturnPath } from './safeNext';
import { defaultRoundId, learnHref, normaliseEnrollmentStatus, resolveCta, seatsLeft } from './state';
import { s } from './strings';

/** Map the POST /api/enrollments row to the card's enrolment shape. */
function fromPostedEnrollment(row, fallbackRoundId) {
    if (!row) return null;
    return {
        id: Number(row.id),
        status: row.status,
        cohortId: row.cohort_id ? Number(row.cohort_id) : fallbackRoundId,
        enrolledAt: row.enrolledAt || new Date().toISOString(),
        learningStartAt: row.learningStartAt || null,
        learningEndAt: row.learningEndAt || null,
        progressPercent: 0,
        hasCertificate: false,
    };
}

function InfoLine({ icon: Icon, tone = 'default', children }) {
    return (
        <li className={cx('flex items-start gap-2 text-body-sm', tone === 'danger' ? 'text-danger-ink' : 'text-ink-2')}>
            <Icon aria-hidden="true" size={16} className={cx('mt-0.5 shrink-0', tone === 'danger' ? 'text-danger' : 'text-ink-icon')} />
            <span className="min-w-0">{children}</span>
        </li>
    );
}

/** Secondary, destructive text action under the card (opens a confirm). */
function QuietDangerButton({ onClick, children }) {
    return (
        <button
            type="button"
            onClick={onClick}
            className={cx('relative w-fit rounded-tag text-body-sm font-medium text-danger-ink underline-offset-4 ui-hover:underline', focusRing, touchTarget)}
        >
            {children}
        </button>
    );
}

/** Grey, inert "button" for states where nothing can be pressed (B1.3c/d/f). */
function UnavailableButton({ icon: Icon, children, outline = false }) {
    return (
        <button
            type="button"
            disabled
            className={cx(
                'inline-flex h-11 w-full cursor-not-allowed items-center justify-center gap-2 rounded-pill px-5 text-body-lg font-medium text-ink-3',
                outline ? 'border border-line bg-surface' : 'bg-muted',
            )}
        >
            {Icon ? <Icon aria-hidden="true" size={18} className="shrink-0" /> : null}
            {children}
        </button>
    );
}

function StatePill({ tone, children }) {
    return (
        <span
            className={cx(
                'inline-flex w-fit rounded-pill px-2.5 py-[3px] text-caption font-medium',
                tone === 'warning' ? 'bg-warn-soft text-warn-ink' : tone === 'danger' ? 'bg-danger-soft text-danger-ink' : 'bg-success-soft text-success-ink',
            )}
        >
            {children}
        </span>
    );
}

function ProgressRow({ percent, label }) {
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-3 text-body-sm">
                <span className="text-ink-2">{label}</span>
                <span className="font-semibold text-ink tabular-nums">{s.percent(percent)}</span>
            </div>
            <ProgressBar value={percent} label={s.progressLabel} />
        </div>
    );
}

function WhatYouGet({ course }) {
    const lessons = course.curriculum?.length || 0;
    const hasQuiz = (course.curriculum || []).some((item) => /quiz|exam|test/i.test(String(item.sectionType || '')));
    const items = [];
    if (lessons) items.push({ icon: course.isMedia ? Captions : Layers, text: course.isMedia ? `${s.getLessons(lessons)} · ${s.getTranscript}` : s.getLessons(lessons) });
    if (course.isMedia) items.push({ icon: Sparkles, text: s.getAssistant });
    if (hasQuiz) items.push({ icon: ListChecks, text: s.getQuiz });
    if (!items.length) return null;
    return (
        <div className="flex flex-col gap-3 border-t border-line-subtle pt-4">
            <p className="m-0 text-body font-semibold text-ink">{s.whatYouGet}</p>
            <ul className="m-0 flex list-none flex-col gap-3 p-0">
                {items.map((item) => (
                    <li key={item.text} className="flex items-center gap-2.5 text-body-sm text-ink">
                        <item.icon aria-hidden="true" size={18} className="shrink-0 text-brand" />
                        <span className="min-w-0">{item.text}</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** Small drawn certificate (course data only — no sample name or code). */
function CertificateMini({ course }) {
    if (!course.hasCertificate) return null;
    return (
        <div className="flex items-center gap-3 rounded-control-sm bg-subtle p-3">
            <div aria-hidden="true" className="flex h-[79px] w-[112px] shrink-0 flex-col items-center justify-center gap-0.5 border border-line bg-surface px-2 text-center">
                <span className="text-[8px] font-semibold leading-[10px] text-brand-strong">GoSkillUp</span>
                <span className="text-[9px] font-semibold leading-3 text-ink">ใบประกาศนียบัตร</span>
                <span className="line-clamp-2 text-[7px] leading-[9px] text-ink-2">{course.title}</span>
                <Award size={14} className="mt-0.5 text-brand" />
            </div>
            <div className="flex min-w-0 flex-col gap-0.5">
                <p className="m-0 text-body font-semibold text-ink">{s.certificateMini}</p>
                <p className="m-0 text-body-sm text-ink-2">{s.verifiableByQr}</p>
            </div>
        </div>
    );
}

/**
 * The sticky enrol card (Figma 431:12395 and the B1.3a–g variants). `now` is
 * the server's render time, so server and browser pick the same state.
 */
export default function EnrolCard({ course, rounds, enrollment, enrollmentError = false, missingPrerequisites = null, viewer, now, autoEnrol = false }) {
    const router = useRouter();
    const pathname = usePathname();
    const toast = useToast();
    const busy = useRef(false);

    // Local results of this visit (enrol / cancel / coded errors). Each one
    // is tied to the server props it was based on, so a router.refresh()
    // with fresh props replaces it instead of sticking forever.
    const [override, setOverride] = useState(null);
    const local = override && override.base === enrollment ? override : null;
    const current = local && 'enrollment' in local ? local.enrollment : enrollment;
    const forced = local?.forced || null;

    const [roundId, setRoundId] = useState(() => defaultRoundId(rounds, enrollment, now));
    const baseCta = resolveCta({ rounds, enrollment: current, selectedRoundId: roundId, now, missingPrerequisites });
    const cta = forced && forced.roundId === roundId && ['enrol', 'request'].includes(baseCta.kind)
        ? { ...baseCta, kind: forced.kind }
        : baseCta;

    const canEnrolNow = cta.kind === 'enrol' || cta.kind === 'request';
    const [dialog, setDialog] = useState(() => (autoEnrol && viewer && canEnrolNow ? 'enrol' : null));
    const [loginOpen, setLoginOpen] = useState(false);
    const [pending, setPending] = useState(false);

    // Drop the one-shot ?enroll=1 flag so a reload does not reopen the dialog.
    useEffect(() => {
        if (autoEnrol) router.replace(pathname, { scroll: false });
    }, [autoEnrol, pathname, router]);

    const roundOptions = useMemo(
        () => rounds.map((round) => ({ value: String(round.id), label: s.roundOption(round.name, thaiRange(round.startAt, round.endAt)) })),
        [rounds],
    );

    const status = normaliseEnrollmentStatus(current?.status);
    const percent = status === 'completed' ? 100 : Math.max(0, Math.min(100, Number(current?.progressPercent) || 0));
    const round = cta.round;

    const openEnrol = () => {
        if (!viewer) {
            setLoginOpen(true);
            return;
        }
        setDialog('enrol');
    };

    const enrol = async () => {
        if (busy.current || !round) return;
        busy.current = true;
        setPending(true);
        try {
            const result = await apiFetch('/api/enrollments', {
                method: 'POST',
                body: { courseId: Number(course.id), cohortId: round.id },
                onUnauthorized: () => undefined,
            });
            setDialog(null);
            if (result.ok) {
                const posted = fromPostedEnrollment(result.data?.enrollment, round.id);
                setOverride({ base: enrollment, enrollment: posted });
                toast.success(normaliseEnrollmentStatus(posted?.status) === 'pending' ? s.toastRequested : s.toastEnrolled);
                router.refresh();
                return;
            }
            const failure = enrolFailure(result);
            toast.error(failure.message);
            if (failure.kind) setOverride({ base: enrollment, forced: { roundId: round.id, kind: failure.kind } });
            if (failure.relogin) setLoginOpen(true);
            if (failure.refresh) router.refresh();
        } finally {
            busy.current = false;
            setPending(false);
        }
    };

    const cancel = async () => {
        if (busy.current || !current?.id) return;
        busy.current = true;
        setPending(true);
        const wasPending = status === 'pending';
        try {
            const result = await apiFetch(`/api/enrollments/${Number(current.id)}/cancel`, { method: 'POST', onUnauthorized: () => undefined });
            setDialog(null);
            if (result.ok) {
                setOverride({ base: enrollment, enrollment: null });
                toast.success(wasPending ? s.toastRequestCancelled : s.toastCancelled);
                router.refresh();
                return;
            }
            const failure = cancelFailure(result);
            toast.error(failure.message);
            if (failure.relogin) setLoginOpen(true);
        } finally {
            busy.current = false;
            setPending(false);
        }
    };

    const showPicker = (rounds.length > 0 && ['enrol', 'full', 'closed', 'notOpen'].includes(cta.kind)) || (cta.kind === 'request' && rounds.length > 1);
    const roundPicker = showPicker ? (
        <Field label={s.round}>
            <Select options={roundOptions} value={roundId ? String(roundId) : undefined} onChange={(value) => setRoundId(Number(value))} />
        </Field>
    ) : null;

    const nextLine = cta.next ? <InfoLine icon={Calendar}>{s.nextRoundOpens(thaiRange(cta.next.registrationStart, cta.next.registrationEnd))}</InfoLine> : null;
    const left = round ? seatsLeft(round) : null;

    let body;
    if (enrollmentError) {
        body = <ErrorState title={s.loadFailed} onRetry={() => router.refresh()} className="px-0 py-0" />;
    } else if (cta.kind === 'completed') {
        body = (
            <>
                <StatePill>{s.completed}</StatePill>
                <ProgressRow percent={100} label={s.learnedAll} />
                <div className="flex flex-wrap gap-2">
                    {current?.hasCertificate ? (
                        <Link href={current?.certificateCode ? `/certificates/${encodeURIComponent(current.certificateCode)}` : '/certificates'} className={cx(buttonClasses({ variant: 'primary', size: 'lg', pill: true }), 'flex-1')}>
                            <Award aria-hidden="true" size={18} />
                            {s.viewCertificate}
                        </Link>
                    ) : null}
                    <Link href={learnHref(course)} className={cx(buttonClasses({ variant: current?.hasCertificate ? 'secondary' : 'primary', size: 'lg', pill: true }), 'flex-1')}>
                        <RotateCcw aria-hidden="true" size={18} />
                        {s.reviewLessons}
                    </Link>
                </div>
            </>
        );
    } else if (cta.kind === 'enrolled') {
        body = (
            <>
                <StatePill>{s.enrolled}</StatePill>
                <ProgressRow percent={percent} label={s.learned} />
                <Link href={learnHref(course)} className={buttonClasses({ variant: 'primary', size: 'lg', pill: true, block: true })}>
                    {percent > 0 ? s.continueLearning : s.startLearning}
                </Link>
                {round ? (
                    <ul className="m-0 flex list-none flex-col gap-2 p-0">
                        <InfoLine icon={Calendar}>{s.roundLine(round.name, thaiRange(current?.learningStartAt || round.startAt, current?.learningEndAt || round.endAt))}</InfoLine>
                    </ul>
                ) : null}
                <QuietDangerButton onClick={() => setDialog('cancel')}>{s.cancelEnrolment}</QuietDangerButton>
            </>
        );
    } else if (cta.kind === 'notStarted') {
        // Enrolled, but the round's learning window opens later: the player
        // would refuse, so the start date replaces the learn button.
        body = (
            <>
                <StatePill>{s.enrolled}</StatePill>
                <UnavailableButton icon={CalendarClock}>{s.learningOpensOn(thaiDate(cta.startsAt))}</UnavailableButton>
                {round ? (
                    <ul className="m-0 flex list-none flex-col gap-2 p-0">
                        <InfoLine icon={Calendar}>{s.roundLine(round.name, thaiRange(current?.learningStartAt || round.startAt, current?.learningEndAt || round.endAt))}</InfoLine>
                    </ul>
                ) : null}
                <QuietDangerButton onClick={() => setDialog('cancel')}>{s.cancelEnrolment}</QuietDangerButton>
            </>
        );
    } else if (cta.kind === 'expired') {
        body = (
            <>
                <StatePill tone="warning">{s.expired}</StatePill>
                <ProgressRow percent={percent} label={s.learned} />
                <Link href={`/courses/${Number(course.id)}/report`} className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true, block: true })}>
                    <ListChecks aria-hidden="true" size={18} />
                    {s.viewResults}
                </Link>
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    <InfoLine icon={Calendar} tone="danger">{s.expiredOn(thaiDate(cta.endedAt))}</InfoLine>
                    {nextLine}
                </ul>
            </>
        );
    } else if (cta.kind === 'prerequisite') {
        // The same rule POST /api/enrollments enforces (PREREQUISITES_MISSING),
        // shown before the learner tries: each missing course is a way forward.
        body = (
            <>
                <p className="m-0 text-stat text-ink">{s.free}</p>
                <UnavailableButton icon={Lock}>{s.prerequisiteButton}</UnavailableButton>
                <div className="flex flex-col gap-2">
                    <p className="m-0 text-body-sm font-medium text-ink">{s.prerequisiteTitle}</p>
                    <ul className="m-0 flex list-none flex-col gap-2 p-0">
                        {cta.missing.map((item) => (
                            <li key={item.id} className="min-w-0">
                                <Link href={`/courses/${Number(item.id)}`} className={cx(buttonClasses({ variant: 'secondary', pill: true, block: true }), 'justify-between')}>
                                    <span className="min-w-0 truncate">{item.title}</span>
                                    <ArrowRight aria-hidden="true" size={16} className="shrink-0" />
                                </Link>
                            </li>
                        ))}
                    </ul>
                </div>
            </>
        );
    } else if (cta.kind === 'suspended') {
        // An admin hold: no learning, no enrolment, no cancel (the server refuses all three).
        body = (
            <>
                <StatePill tone="danger">{s.suspended}</StatePill>
                <UnavailableButton icon={Ban}>{s.suspendedButton}</UnavailableButton>
            </>
        );
    } else if (cta.kind === 'pending') {
        body = (
            <>
                <p className="m-0 text-stat text-ink">{s.free}</p>
                <UnavailableButton icon={Hourglass} outline>{s.pending}</UnavailableButton>
                <div role="status" className="flex items-start gap-3 rounded-control-sm border border-brand-line bg-brand-soft p-3 text-body text-ink">
                    <Info aria-hidden="true" size={20} className="mt-px shrink-0 text-brand" />
                    <div className="flex min-w-0 flex-col">
                        {cta.sentAt ? <span>{s.pendingSent(thaiDate(cta.sentAt))}</span> : null}
                        <span>{s.pendingNotify}</span>
                    </div>
                </div>
                <QuietDangerButton onClick={() => setDialog('cancel')}>{s.cancelRequest}</QuietDangerButton>
            </>
        );
    } else {
        const info = [];
        if (cta.kind === 'enrol' && round) {
            info.push(<InfoLine key="reg" icon={Calendar}>{round.registrationEnd ? s.registrationUntil(thaiDate(round.registrationEnd)) : s.registrationAlways}</InfoLine>);
            if (left !== null) info.push(<InfoLine key="seats" icon={Users}>{s.seatsLeft(left, Number(round.maxLearners))}</InfoLine>);
        }
        if (cta.kind === 'request') info.push(<InfoLine key="approval" icon={Info}>{s.approvalNote}</InfoLine>);
        if (cta.kind === 'full' && round) {
            if (round.maxLearners) info.push(<InfoLine key="seats" icon={Users} tone="danger">{s.seatsFull(Number(round.maxLearners))}</InfoLine>);
            if (nextLine) info.push(<span key="next" className="contents">{nextLine}</span>);
        }
        if (cta.kind === 'closed' && round) {
            if (round.registrationEnd) info.push(<InfoLine key="closed" icon={Calendar} tone="danger">{s.closedOn(thaiDate(round.registrationEnd))}</InfoLine>);
            if (nextLine) info.push(<span key="next" className="contents">{nextLine}</span>);
        }
        if (cta.kind === 'notOpen' && round) {
            info.push(<InfoLine key="opens" icon={Calendar}>{s.opensRange(round.registrationEnd ? thaiRange(round.registrationStart, round.registrationEnd) : thaiDate(round.registrationStart))}</InfoLine>);
            if (round.startAt) info.push(<InfoLine key="starts" icon={Calendar}>{s.learningStarts(thaiDate(round.startAt))}</InfoLine>);
        }

        let action;
        if (cta.kind === 'enrol') action = <Button size="lg" pill block onClick={openEnrol}>{s.enrol}</Button>;
        else if (cta.kind === 'request') action = <Button size="lg" pill block onClick={openEnrol}>{s.requestEnrol}</Button>;
        else if (cta.kind === 'full') action = <UnavailableButton>{s.roundFull}</UnavailableButton>;
        else if (cta.kind === 'closed') action = <UnavailableButton>{s.registrationClosed}</UnavailableButton>;
        else if (cta.kind === 'notOpen') action = <UnavailableButton>{s.notOpenYet}</UnavailableButton>;
        else action = <UnavailableButton>{s.noRound}</UnavailableButton>;

        body = (
            <>
                <p className="m-0 text-stat text-ink">{s.free}</p>
                {action}
                {roundPicker}
                {info.length ? <ul className="m-0 flex list-none flex-col gap-2 p-0">{info}</ul> : null}
            </>
        );
    }

    const lessons = course.curriculum?.length || 0;
    const content = [lessons ? s.lessons(lessons) : null, duration(course.estimatedMinutes)].filter(Boolean).join(' · ');
    const isRequest = cta.kind === 'request';
    const progressText = s.percent(percent);

    return (
        <div data-cta={enrollmentError ? 'error' : cta.kind} className="flex flex-col gap-4 rounded-control border border-line bg-surface p-5 shadow-elev-md">
            <Cover src={course.coverUrl} alt="" priority sizes="(max-width: 1024px) 100vw, 344px" className="aspect-[342/194] w-full shrink-0 rounded-control-sm" />
            {body}
            <WhatYouGet course={course} />
            <CertificateMini course={course} />

            <ConfirmDialog
                open={dialog === 'enrol'}
                onCancel={() => !pending && setDialog(null)}
                onConfirm={enrol}
                loading={pending}
                title={isRequest ? s.confirmRequestTitle : s.confirmEnrolTitle}
                details={[
                    { label: s.detailCourse, value: course.title },
                    ...(round ? [{ label: s.detailRound, value: s.roundLine(round.name, thaiRange(round.startAt, round.endAt)) }] : []),
                    ...(content ? [{ label: s.detailContent, value: content }] : []),
                    { label: s.detailCost, value: s.free },
                ]}
                confirmLabel={isRequest ? s.confirmRequest : s.confirmEnrol}
            >
                {isRequest || course.hasCertificate ? (
                    <div className="flex items-start gap-2.5 rounded-control-sm border border-brand-line bg-brand-soft p-3 text-body-sm text-ink">
                        <Info aria-hidden="true" size={18} className="mt-px shrink-0 text-brand" />
                        <p className="m-0 min-w-0">{isRequest ? s.confirmRequestInfo : s.confirmEnrolInfo}</p>
                    </div>
                ) : null}
            </ConfirmDialog>

            <ConfirmDialog
                open={dialog === 'cancel'}
                onCancel={() => !pending && setDialog(null)}
                onConfirm={cancel}
                loading={pending}
                tone="danger"
                icon={TriangleAlert}
                title={status === 'pending' ? s.confirmCancelRequestTitle : s.confirmCancelTitle}
                details={[
                    { label: s.detailCourse, value: course.title },
                    ...(status === 'pending' ? [] : [{ label: s.detailProgress, value: progressText }]),
                    ...(current?.hasCertificate ? [{ label: s.detailCertificate, value: s.certificateStays }] : []),
                ]}
                warning={status === 'pending' ? s.cancelRequestWarning : s.cancelWarning}
                warningTone="danger"
                size="md"
                cancelLabel={s.keepEnrolment}
                confirmLabel={status === 'pending' ? s.confirmCancelRequest : s.confirmCancel}
            />

            <LoginModal open={loginOpen} onClose={() => setLoginOpen(false)} course={course} nextPath={courseReturnPath(course.id)} />
        </div>
    );
}
