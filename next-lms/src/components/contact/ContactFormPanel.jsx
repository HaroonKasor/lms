'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CircleCheck } from 'lucide-react';
import { Checkbox, Field, FieldError, Input, Select, Textarea, buttonClasses, cx, useToast } from '@/components/ui';
import { formatThaiDate } from '@/components/ui/format';
import { apiFetch } from '@/lib/client/apiFetch';
import { LIMITS, composeMessage, initialMessage, mapContactError, validateContact } from './contactRules';
import { contactStrings as s } from './strings';

const FIELD_ORDER = ['topic', 'name', 'email', 'phone', 'orgName', 'learners', 'message', 'consent'];
const FIELD_ID = { topic: 'contact-topic-0', name: 'contact-name', email: 'contact-email', phone: 'contact-phone', orgName: 'contact-org', learners: 'contact-learners', message: 'contact-message', consent: 'contact-consent' };

function pad(n) {
    return String(n).padStart(2, '0');
}

/**
 * Contact form (B10.1 / B10.2) and the sent state (B10.3).
 * topics: [{ id, label }] from GET /api/contact/topics.
 * A hidden honeypot field silently "sends" bot submissions without calling the API.
 */
export default function ContactForm({ topics, defaultTopic = '', reference = null }) {
    const toast = useToast();
    const [values, setValues] = useState({ topic: defaultTopic, name: '', email: '', phone: '', orgName: '', learners: '', message: initialMessage(reference), consent: false, website: '' });
    const [errors, setErrors] = useState({});
    const [sending, setSending] = useState(false);
    const [sent, setSent] = useState(null);

    const set = (field) => (eventOrValue) => {
        const value = eventOrValue?.target ? (eventOrValue.target.type === 'checkbox' ? eventOrValue.target.checked : eventOrValue.target.value) : eventOrValue;
        setValues((prev) => ({ ...prev, [field]: value }));
        if (errors[field]) setErrors((prev) => ({ ...prev, [field]: undefined }));
    };

    const focusFirst = (found) => {
        const first = FIELD_ORDER.find((field) => found[field]);
        if (first) document.getElementById(FIELD_ID[first])?.focus();
    };

    const onSubmit = async (event) => {
        event.preventDefault();
        if (sending) return;
        const found = validateContact(values);
        setErrors(found);
        if (Object.keys(found).length) {
            focusFirst(found);
            return;
        }
        const topicLabel = topics.find((t) => t.id === values.topic)?.label || '';
        const done = () => setSent({ email: values.email.trim(), topic: topicLabel, at: new Date() });
        if (values.website) {
            done(); // honeypot filled: a bot. Pretend success, send nothing.
            return;
        }
        setSending(true);
        const result = await apiFetch('/api/contact', {
            method: 'POST',
            body: { topic: values.topic, name: values.name.trim(), email: values.email.trim(), message: composeMessage(values) },
        });
        setSending(false);
        if (result.ok) {
            done();
            return;
        }
        const mapped = mapContactError(result.error);
        if (mapped.fields) {
            setErrors(mapped.fields);
            focusFirst(mapped.fields);
        } else {
            toast.error(mapped.toast);
        }
    };

    if (sent) return <SentCard sent={sent} />;

    const isOrg = values.topic === 'organization';
    return (
        <form onSubmit={onSubmit} noValidate className="flex w-full flex-col gap-7" aria-busy={sending || undefined}>
            <fieldset className="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0" aria-describedby={errors.topic ? 'contact-topic-error' : undefined}>
                <legend className="mb-2.5 p-0 text-body-sm font-medium text-ink">
                    {s.topic}
                    <span aria-hidden="true" className="text-danger-ink"> *</span>
                </legend>
                <div className="flex flex-wrap gap-2">
                    {topics.map((topic, i) => (
                        <label key={topic.id} className="relative">
                            <input
                                id={`contact-topic-${i}`}
                                type="radio"
                                name="topic"
                                value={topic.id}
                                checked={values.topic === topic.id}
                                onChange={set('topic')}
                                className="peer sr-only"
                            />
                            <span
                                className={cx(
                                    'inline-flex min-h-9 cursor-pointer items-center rounded-pill border px-4 text-body font-medium transition-colors duration-150 max-sm:min-h-11 motion-reduce:transition-none',
                                    'peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus peer-focus-visible:outline-solid',
                                    values.topic === topic.id ? 'border-brand bg-brand text-on-brand' : 'border-line bg-surface text-ink-2 hover:border-line-strong hover:text-ink',
                                )}
                            >
                                {topic.label}
                            </span>
                        </label>
                    ))}
                </div>
                {errors.topic ? <FieldError id="contact-topic-error">{errors.topic}</FieldError> : null}
            </fieldset>

            <div className="grid grid-cols-1 gap-x-6 gap-y-7 sm:grid-cols-2">
                <Field label={s.name} required error={errors.name} id="contact-name">
                    <Input value={values.name} onChange={set('name')} maxLength={LIMITS.name} autoComplete="name" placeholder={s.namePlaceholder} />
                </Field>
                <Field label={s.email} required error={errors.email} id="contact-email">
                    <Input type="email" value={values.email} onChange={set('email')} maxLength={LIMITS.email} autoComplete="email" inputMode="email" placeholder={s.emailPlaceholder} />
                </Field>
                <Field label={s.phone} error={errors.phone} id="contact-phone">
                    <Input type="tel" value={values.phone} onChange={set('phone')} maxLength={LIMITS.phone} autoComplete="tel" inputMode="tel" placeholder={s.phonePlaceholder} />
                </Field>
            </div>

            {isOrg ? (
                <fieldset className="m-0 flex min-w-0 flex-col gap-4 rounded-control-sm border-0 bg-subtle p-5">
                    <legend className="float-left mb-4 w-full p-0 text-body font-semibold text-ink">{s.orgSection}</legend>
                    <div className="grid grid-cols-1 gap-x-6 gap-y-7 sm:grid-cols-2">
                        <Field label={s.orgName} required error={errors.orgName} id="contact-org">
                            <Input value={values.orgName} onChange={set('orgName')} maxLength={LIMITS.orgName} autoComplete="organization" placeholder={s.orgNamePlaceholder} />
                        </Field>
                        <Field label={s.learners} required error={errors.learners} id="contact-learners">
                            <Select options={s.learnerOptions.map((o) => ({ value: o, label: o }))} value={values.learners || null} onChange={set('learners')} placeholder={s.learnersPlaceholder} />
                        </Field>
                    </div>
                </fieldset>
            ) : null}

            <Field label={s.message} required error={errors.message} id="contact-message">
                <Textarea value={values.message} onChange={set('message')} maxLength={LIMITS.message} rows={3} placeholder={s.messagePlaceholder[values.topic] || s.messagePlaceholder.default} />
            </Field>

            {/* Honeypot: hidden from people and assistive tech; bots fill it. */}
            <div aria-hidden="true" className="absolute -left-[9999px] h-px w-px overflow-hidden">
                <label htmlFor="contact-website">{s.honeypot}</label>
                <input id="contact-website" name="website" tabIndex={-1} autoComplete="off" value={values.website} onChange={set('website')} />
            </div>

            <div className="flex flex-col gap-1.5">
                <Checkbox
                    id="contact-consent"
                    checked={values.consent}
                    onChange={set('consent')}
                    invalid={Boolean(errors.consent)}
                    aria-describedby={errors.consent ? 'contact-consent-error' : undefined}
                    label={
                        <>
                            {s.consentBefore}
                            <Link href="/privacy" target="_blank" className="text-brand-strong underline underline-offset-2 hover:text-ink">
                                {s.consentLink}
                            </Link>
                            <span aria-hidden="true" className="text-danger-ink"> *</span>
                        </>
                    }
                />
                {errors.consent ? <FieldError id="contact-consent-error">{errors.consent}</FieldError> : null}
            </div>

            <div>
                <button type="submit" disabled={sending} className={buttonClasses({ variant: 'primary', size: 'lg', pill: true, loading: sending })}>
                    {s.submit}
                </button>
            </div>
        </form>
    );
}

function SentCard({ sent }) {
    const time = `${pad(sent.at.getHours())}:${pad(sent.at.getMinutes())}`;
    return (
        <section aria-labelledby="contact-sent-title" role="status" className="flex flex-col gap-6 rounded-control border border-line bg-surface p-6 sm:p-10">
            <span aria-hidden="true" className="flex size-14 items-center justify-center rounded-pill bg-success-soft text-success">
                <CircleCheck size={28} />
            </span>
            <div className="flex flex-col gap-3">
                <h2 id="contact-sent-title" className="m-0 text-[28px] font-semibold leading-[42px] text-ink">
                    {s.sent.title}
                </h2>
                <p className="m-0 break-words text-body-lg text-ink-2">{s.sent.body(sent.email)}</p>
            </div>
            <dl className="m-0 grid grid-cols-[96px_minmax(0,1fr)] gap-x-6 gap-y-2 border-t border-line pt-5 text-body sm:grid-cols-[120px_minmax(0,1fr)]">
                <dt className="text-ink-3">{s.sent.topic}</dt>
                <dd className="m-0 font-medium text-ink">{sent.topic}</dd>
                <dt className="text-ink-3">{s.sent.sentAt}</dt>
                <dd className="m-0 font-medium text-ink tabular-nums">{s.sent.at(formatThaiDate(sent.at), time)}</dd>
            </dl>
            <div className="flex flex-wrap items-center gap-6">
                <Link href="/courses" className={buttonClasses({ variant: 'primary', size: 'lg', pill: true })}>
                    {s.sent.courses}
                </Link>
                <Link href="/" className="inline-flex min-h-11 items-center rounded-tag text-body-lg font-medium text-brand-strong hover:text-ink">
                    {s.sent.home}
                </Link>
            </div>
        </section>
    );
}
