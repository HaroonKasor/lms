'use client';

import { Fragment, useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { Award, Check, ClipboardList, Send } from 'lucide-react';
import { Button, EmptyState, Field, FieldError, Label, RadioGroup, Textarea, buttonClasses, formatThaiDate, useToast } from '@/components/ui';
import { cx, colorTransition, focusRing } from '@/components/ui/cx';
import { CONTAINER } from '@/components/catalog/layoutClasses';
import { apiFetch } from '@/lib/client/apiFetch';
import ScaleInput from './ScaleInput';
import { TEXT_MAX, allQuestions, buildAnswers, missingFromError, pickCourseCertificate, requiredMessageKey } from './logic';
import { qs } from './strings';

const PAGE = 'min-h-[calc(100dvh-68px)] bg-canvas';
const CARD = 'rounded-control border border-line bg-surface';

/** Server or network failure → Thai text the learner can act on. */
export function submitError(result) {
    const code = result?.error?.code;
    if (qs.errors[code]) return qs.errors[code];
    const message = result?.error?.message;
    if (message && /[฀-๿]/.test(message) && result?.status && result.status < 500) return message;
    return qs.errors.generic;
}

/** The learner's real certificate for this course (L2.2 / L2.4 preview); nothing when there is none. */
function CertificatePreview({ certificate }) {
    if (!certificate) return null;
    return (
        <Link
            href={`/certificates/${encodeURIComponent(certificate.code)}`}
            aria-label={qs.certificateAlt(certificate.courseName)}
            className={cx('block w-full max-w-[372px] rounded-control-sm border border-line bg-surface p-2', colorTransition, focusRing, 'ui-hover:border-brand-line')}
        >
            <div aria-hidden="true" className="flex aspect-[1.414] flex-col items-center justify-center gap-1 rounded-tag border border-brand-tint px-4 text-center">
                <span className="flex items-center gap-1 text-caption font-semibold text-ink">
                    <img src="/brand/gsu-mark.svg" alt="" width={14} height={14} />
                    GoSkillUp
                </span>
                <span className="text-h4 text-ink">{qs.certificateTitle}</span>
                {certificate.recipientName ? (
                    <>
                        <span className="text-[10px] leading-3 text-ink-3">{qs.certificateGiven}</span>
                        <span className="line-clamp-1 text-body font-semibold text-brand-strong">{certificate.recipientName}</span>
                    </>
                ) : null}
                <span className="text-[10px] leading-3 text-ink-3">{qs.certificateCompleted}</span>
                <span className="line-clamp-2 text-body-sm font-medium text-ink">{certificate.courseName}</span>
                {certificate.issuedAt ? <span className="text-[10px] leading-3 text-ink-3">{formatThaiDate(certificate.issuedAt, { long: true })}</span> : null}
                <span className="mt-1 font-code text-[10px] leading-3 text-ink-2">{certificate.code}</span>
            </div>
        </Link>
    );
}

/** L2.2 thank you · L2.4 already answered · not eligible. One centred card, no sub-lines. */
export function Outcome({ kind, course, certificateReady, fetcher = apiFetch }) {
    const headingRef = useRef(null);
    const [certificate, setCertificate] = useState(null);
    const showCertificate = kind === 'already' || (kind === 'thanks' && certificateReady);

    useEffect(() => {
        headingRef.current?.focus();
    }, [kind]);

    useEffect(() => {
        if (!showCertificate) return undefined;
        let alive = true;
        fetcher('/api/certificates').then((result) => {
            if (alive && result.ok) setCertificate(pickCourseCertificate(result.data, course.id));
        });
        return () => {
            alive = false;
        };
    }, [showCertificate, fetcher, course.id]);

    const title = kind === 'thanks' ? qs.thanks : kind === 'already' ? qs.alreadyAnswered : qs.notEligible;
    const done = kind !== 'ineligible';
    return (
        <div className={PAGE}>
            <div className={cx(CONTAINER, 'flex justify-center pb-16 pt-10 sm:pt-20')}>
                <section aria-labelledby="questionnaire-outcome" className={cx(CARD, 'flex w-full max-w-[630px] flex-col items-center gap-6 px-5 py-10 text-center sm:px-12 sm:py-12')}>
                    <span aria-hidden="true" className="flex size-[72px] items-center justify-center rounded-pill bg-brand-soft text-brand">
                        {done ? <Check size={32} /> : <ClipboardList size={30} />}
                    </span>
                    <h1 ref={headingRef} id="questionnaire-outcome" tabIndex={-1} className="m-0 text-h2 text-ink outline-none">
                        {title}
                    </h1>
                    {showCertificate ? <CertificatePreview certificate={certificate} /> : null}
                    <div className="flex w-full flex-wrap justify-center gap-3 max-sm:flex-col">
                        {showCertificate ? (
                            <>
                                <Link href="/certificates" className={buttonClasses({ size: 'lg', pill: true })}>
                                    <Award aria-hidden="true" size={18} className="shrink-0" />
                                    {qs.viewCertificates}
                                </Link>
                                <Link href="/dashboard" className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>
                                    {qs.backHome}
                                </Link>
                            </>
                        ) : (
                            <>
                                <Link href={`/courses/${course.id}`} className={buttonClasses({ size: 'lg', pill: true })}>
                                    {qs.backToCourse}
                                </Link>
                                {done ? (
                                    <Link href="/dashboard" className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>
                                        {qs.backHome}
                                    </Link>
                                ) : null}
                            </>
                        )}
                    </div>
                </section>
            </div>
        </div>
    );
}

function Question({ question, value, onChange, error, registerFocus }) {
    const labelId = `qn-${question.id}-label`;
    const errorId = error ? `qn-${question.id}-error` : undefined;
    const wrapRef = useRef(null);
    const firstRef = useRef(null);

    useEffect(() => {
        registerFocus(question.id, () => {
            const target = firstRef.current || wrapRef.current?.querySelector('input, textarea');
            wrapRef.current?.scrollIntoView({ block: 'center', behavior: window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
            target?.focus({ preventScroll: true });
        });
        return () => registerFocus(question.id, null);
    }, [question.id, registerFocus]);

    if (question.type === 'SCALE') {
        return (
            <div ref={wrapRef} data-question={question.id} className="flex flex-col gap-3">
                <Label as="span" id={labelId} required={question.required} className="text-body font-semibold">
                    {question.text}
                </Label>
                <ScaleInput
                    ref={firstRef}
                    name={`qn-${question.id}`}
                    value={value}
                    onChange={onChange}
                    minLabel={question.scaleMinLabel}
                    maxLabel={question.scaleMaxLabel}
                    labelledBy={labelId}
                    describedBy={errorId}
                    invalid={Boolean(error)}
                />
                <FieldError id={errorId}>{error}</FieldError>
            </div>
        );
    }
    if (question.type === 'CHOICE') {
        return (
            <div ref={wrapRef} data-question={question.id}>
                <RadioGroup
                    name={`qn-${question.id}`}
                    label={question.text}
                    required={question.required}
                    options={question.options.map((option) => ({ value: String(option.id), label: option.label }))}
                    value={value === undefined ? null : String(value)}
                    onChange={(next) => onChange(Number(next))}
                    error={error}
                    labelClassName="text-body font-semibold text-ink"
                />
            </div>
        );
    }
    return (
        <div ref={wrapRef} data-question={question.id}>
            <Field label={question.text} required={question.required} error={error} className="[&>label]:text-body [&>label]:font-semibold">
                <Textarea
                    value={value ?? ''}
                    onChange={(event) => onChange(event.target.value)}
                    maxLength={TEXT_MAX}
                    placeholder={qs.textPlaceholder}
                    rows={3}
                />
            </Field>
        </div>
    );
}

/** L2.1 / L2.3 form. */
export function QuestionnaireForm({ course, questionnaire, onDone, fetcher = apiFetch }) {
    const toast = useToast();
    const [answers, setAnswers] = useState({});
    const [missing, setMissing] = useState([]);
    const [submitting, setSubmitting] = useState(false);
    const lock = useRef(false);
    const focusers = useRef(new Map());
    const registerFocus = useCallback((id, fn) => {
        if (fn) focusers.current.set(id, fn);
        else focusers.current.delete(id);
    }, []);
    const questions = allQuestions(questionnaire);

    const setAnswer = (id, value) => {
        setAnswers((current) => ({ ...current, [id]: value }));
        setMissing((current) => (current.includes(id) ? current.filter((x) => x !== id) : current));
    };

    const submit = async (event) => {
        event.preventDefault();
        // One request at a time: double clicks and Enter repeats are dropped.
        if (lock.current) return;
        lock.current = true;
        setSubmitting(true);
        try {
            const result = await fetcher(`/api/courses/${course.id}/questionnaire`, { method: 'POST', body: { answers: buildAnswers(questionnaire, answers) } });
            if (result.ok) {
                onDone({ kind: 'thanks', certificateReady: result.data?.certificateReady === true });
                return;
            }
            const code = result.error?.code;
            if (code === 'ALREADY_ANSWERED') return onDone({ kind: 'already' });
            if (code === 'NOT_ELIGIBLE') return onDone({ kind: 'ineligible' });
            const mapped = missingFromError(questionnaire, result);
            if (mapped.missing.length) {
                setMissing(mapped.missing);
                toast.error(qs.missingToast(mapped.missing.length));
                // Focus after the error text renders so it is announced with the field.
                requestAnimationFrame(() => focusers.current.get(mapped.focusId)?.());
                return;
            }
            if (result.status !== 401) toast.error(submitError(result));
        } finally {
            lock.current = false;
            setSubmitting(false);
        }
    };

    if (!questions.length) {
        return (
            <div className={PAGE}>
                <div className={cx(CONTAINER, 'flex justify-center pb-16 pt-10')}>
                    <EmptyState title={qs.empty} className={cx(CARD, 'w-full max-w-[788px] py-14')} />
                </div>
            </div>
        );
    }

    return (
        <div className={PAGE}>
            <div className={cx(CONTAINER, 'flex justify-center pb-16 pt-6 sm:pt-10')}>
                <div className="flex w-full max-w-[788px] flex-col gap-6">
                    <h1 className="m-0 break-words text-h3 text-ink sm:text-h2">{qs.pageTitle(course.title)}</h1>
                    <form noValidate onSubmit={submit} className={cx(CARD, 'flex flex-col gap-8 p-5 sm:p-8')}>
                        {questionnaire.sections.map((section) => (
                            <section key={section.id} aria-labelledby={`qs-${section.id}`} className="flex flex-col gap-6 sm:gap-8">
                                <h2 id={`qs-${section.id}`} className="m-0 text-h3 text-ink">
                                    {section.title || questionnaire.title}
                                </h2>
                                {section.questions.map((question, index) => {
                                    const previous = section.questions[index - 1];
                                    return (
                                        <Fragment key={question.id}>
                                            {previous && previous.type !== question.type ? <hr className="m-0 border-0 border-t border-line-subtle" /> : null}
                                            <Question
                                                question={question}
                                                value={answers[question.id]}
                                                onChange={(value) => setAnswer(question.id, value)}
                                                error={missing.includes(question.id) ? qs[requiredMessageKey(question.type)] : undefined}
                                                registerFocus={registerFocus}
                                            />
                                        </Fragment>
                                    );
                                })}
                            </section>
                        ))}
                        <div className="flex justify-end">
                            <Button type="submit" size="lg" pill leadingIcon={Send} loading={submitting} className="max-sm:w-full">
                                {submitting ? qs.submitting : qs.submit}
                            </Button>
                        </div>
                    </form>
                </div>
            </div>
        </div>
    );
}

/** /courses/[id]/questionnaire client root: the form, then the outcome screen. */
export default function QuestionnaireView({ course, status, questionnaire, fetcher = apiFetch }) {
    const initial = status === 'ALREADY_ANSWERED' ? { kind: 'already' } : status === 'NOT_ELIGIBLE' ? { kind: 'ineligible' } : null;
    const [outcome, setOutcome] = useState(initial);
    if (outcome) return <Outcome kind={outcome.kind} course={course} certificateReady={outcome.certificateReady} fetcher={fetcher} />;
    return <QuestionnaireForm course={course} questionnaire={questionnaire} onDone={setOutcome} fetcher={fetcher} />;
}
