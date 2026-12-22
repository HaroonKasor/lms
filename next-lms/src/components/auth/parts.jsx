'use client';

import { useId, useState } from 'react';
import Link from 'next/link';
import { Check, CircleCheck, Eye, EyeOff, Mail } from 'lucide-react';
import { Field, Input, cx } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { Logo, SkipLink } from '@/components/shells/parts';
import { passwordRules, passwordStrength } from './policy';
import { s } from './strings';

/**
 * Two halves (Figma B7.x / B8.x, 1440): logo bar + centred form on the left,
 * a soft-blue rounded panel on the right. Under 1024px the panel is dropped
 * and the form takes the screen.
 */
export function AuthLayout({ aside, headerEnd, children }) {
    return (
        <div className="flex min-h-[calc(100dvh-var(--cookie-bar-space,0px))] bg-surface font-brand text-ink">
            <SkipLink />
            <div className={cx('flex min-w-0 flex-1 flex-col', aside && 'lg:max-w-[50%]')}>
                <header className="flex h-[68px] shrink-0 items-center justify-between gap-3 border-b border-line px-4 sm:px-6 lg:px-10">
                    <Logo tagline />
                    {headerEnd}
                </header>
                <main id="main" tabIndex={-1} className="flex flex-1 items-center justify-center px-4 py-10 outline-none sm:px-6">
                    <div className="w-full max-w-[400px]">{children}</div>
                </main>
            </div>
            {aside ? (
                <aside className="hidden min-w-0 flex-1 p-4 lg:flex">
                    <div className="flex w-full flex-col rounded-[28px] bg-brand-soft px-12 py-12">{aside}</div>
                </aside>
            ) : null}
        </div>
    );
}

/** Big round icon above a status title (mail / success). */
export function StatusIcon({ tone = 'brand' }) {
    const Icon = tone === 'success' ? CircleCheck : Mail;
    return (
        <span aria-hidden="true" className={cx('inline-flex size-14 items-center justify-center rounded-pill', tone === 'success' ? 'bg-success-soft text-success' : 'bg-brand-soft text-brand')}>
            <Icon size={24} />
        </span>
    );
}

export function AuthTitle({ children, as: Tag = 'h1' }) {
    return <Tag className="m-0 text-h2 text-ink">{children}</Tag>;
}

/** Vertical steps card (B7.5 / B8.x right panel). status: done | current | upcoming. */
export function StepsCard({ steps, label }) {
    return (
        <div className="flex flex-1 items-center justify-center">
            <ol aria-label={label} className="m-0 w-full max-w-[432px] list-none rounded-control border border-line bg-surface p-7 shadow-elev-md">
                {steps.map((step, index) => {
                    const last = index === steps.length - 1;
                    return (
                        <li key={step.label} aria-current={step.status === 'current' ? 'step' : undefined} className="relative flex gap-4 pb-14 last:pb-0">
                            {!last ? (
                                <span aria-hidden="true" className={cx('absolute left-[17px] top-9 bottom-0 w-0.5', step.status === 'done' ? 'bg-brand' : 'bg-line')} />
                            ) : null}
                            <span
                                aria-hidden="true"
                                className={cx(
                                    'relative z-[1] inline-flex size-9 shrink-0 items-center justify-center rounded-pill text-body-sm font-semibold',
                                    step.status === 'upcoming' ? 'border border-line-strong bg-surface text-ink-2' : 'bg-brand text-on-brand',
                                )}
                            >
                                {step.status === 'done' ? <Check size={18} /> : index + 1}
                            </span>
                            <span className={cx('pt-1.5 text-body-lg', step.status === 'current' ? 'font-semibold text-ink' : 'text-ink-2')}>
                                {step.label}
                                <span className="sr-only"> ({step.status === 'done' ? 'เสร็จแล้ว' : step.status === 'current' ? 'ขั้นตอนปัจจุบัน' : 'ยังไม่ถึง'})</span>
                            </span>
                        </li>
                    );
                })}
            </ol>
        </div>
    );
}

/** "ดำเนินการต่อด้วย Google" — always through /api/auth/google/start with a validated next. */
export function GoogleButton({ next = '', remember = false }) {
    const query = new URLSearchParams();
    if (next) query.set('next', next);
    query.set('rm', remember ? '1' : '0');
    return (
        <a
            href={`/api/auth/google/start?${query}`}
            className={cx('flex h-11 w-full items-center justify-center gap-2.5 rounded-pill border border-line bg-surface px-5 text-body font-medium text-ink ui-hover:bg-hover', colorTransition, focusRing)}
        >
            <img src="/images/auth/google.svg" alt="" width={20} height={20} className="shrink-0" />
            {s.google}
        </a>
    );
}

export function OrDivider() {
    return (
        <div aria-hidden="true" className="flex items-center gap-3 text-caption text-ink-3">
            <span className="h-px flex-1 bg-line" />
            {s.or}
            <span className="h-px flex-1 bg-line" />
        </div>
    );
}

export function EmailField({ value, onChange, error, disabled, autoFocus = false, onBlur }) {
    return (
        <Field label={s.email} required error={error || undefined}>
            <Input
                type="email"
                inputMode="email"
                autoComplete="email"
                maxLength={255}
                placeholder={s.emailPlaceholder}
                value={value}
                onChange={(event) => onChange(event.target.value)}
                onBlur={onBlur}
                disabled={disabled}
                autoFocus={autoFocus}
            />
        </Field>
    );
}

/** Password input with the eye toggle (Figma: eye icon inside the field, right). */
export function PasswordField({ label = s.password, value, onChange, error, disabled, autoComplete = 'current-password', describedBy, onBlur, placeholder = s.passwordPlaceholder }) {
    const [reveal, setReveal] = useState(false);
    return (
        <Field label={label} required error={error || undefined}>
            <div className="relative">
                <Input
                    type={reveal ? 'text' : 'password'}
                    autoComplete={autoComplete}
                    maxLength={200}
                    placeholder={placeholder}
                    value={value}
                    onChange={(event) => onChange(event.target.value)}
                    onBlur={onBlur}
                    disabled={disabled}
                    aria-describedby={describedBy}
                    className="pr-12"
                />
                <button
                    type="button"
                    onClick={() => setReveal((on) => !on)}
                    aria-label={reveal ? s.hidePassword : s.showPassword}
                    aria-pressed={reveal}
                    className={cx('absolute right-1.5 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-pill text-ink-icon ui-hover:bg-hover', focusRing)}
                >
                    {reveal ? <EyeOff aria-hidden="true" size={18} /> : <Eye aria-hidden="true" size={18} />}
                </button>
            </div>
        </Field>
    );
}

const STRENGTH_TONE = ['bg-danger', 'bg-warn', 'bg-brand', 'bg-success'];
const STRENGTH_TEXT = ['text-danger-ink', 'text-warn-ink', 'text-brand-strong', 'text-success-ink'];

/** B8.6: strength bar + the policy checklist, announced politely while typing. */
export function PasswordChecklist({ password, id }) {
    const rules = passwordRules(password);
    const level = passwordStrength(password);
    const autoId = useId();
    if (!password) return null;
    return (
        <div id={id || autoId} className="-mt-1 flex flex-col gap-2">
            <div className="flex items-center gap-3">
                <div aria-hidden="true" className="grid flex-1 grid-cols-4 gap-1.5">
                    {[0, 1, 2, 3].map((n) => (
                        <span key={n} className={cx('h-1 rounded-pill', n <= level ? STRENGTH_TONE[level] : 'bg-muted')} />
                    ))}
                </div>
                <span className={cx('shrink-0 text-caption font-medium', STRENGTH_TEXT[level])}>{s.strengthText(s.strength[level])}</span>
            </div>
            <ul aria-live="polite" className="m-0 flex list-none flex-col gap-1.5 p-0">
                {rules.map((rule) => (
                    <li key={rule.id} className={cx('flex items-center gap-2 text-body-sm', rule.met ? 'text-ink' : 'text-ink-2')}>
                        <span aria-hidden="true" className={cx('inline-flex size-4 shrink-0 items-center justify-center rounded-pill border', rule.met ? 'border-success bg-success-soft text-success' : 'border-line-input')}>
                            {rule.met ? <Check size={11} strokeWidth={3} /> : null}
                        </span>
                        {rule.label}
                        <span className="sr-only"> ({rule.met ? s.ruleMet : s.ruleNotMet})</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

/** "ยังไม่มีบัญชี? สมัครฟรี" style footer line. */
export function SwitchLine({ text, href, label }) {
    return (
        <p className="m-0 text-center text-body text-ink-2">
            {text}{' '}
            <Link href={href} className={cx('rounded-tag font-semibold text-brand-strong ui-hover:underline', focusRing)}>
                {label}
            </Link>
        </p>
    );
}

/** Text-style action under a status card ("เปลี่ยนอีเมล"). */
export function TextLink({ href, onClick, children }) {
    const className = cx('mx-auto w-fit rounded-tag text-body font-medium text-brand-strong ui-hover:underline', focusRing);
    return href ? <Link href={href} className={className}>{children}</Link> : <button type="button" onClick={onClick} className={className}>{children}</button>;
}
