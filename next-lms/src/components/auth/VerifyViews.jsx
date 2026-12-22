'use client';

import { useState } from 'react';
import Link from 'next/link';
import { BookOpen, ChevronRight, ClipboardList, MapPin, TriangleAlert } from 'lucide-react';
import { Button, buttonClasses, cx, useToast } from '@/components/ui';
import { focusRing } from '@/components/ui/cx';
import { AuthLayout, AuthTitle, EmailField, StatusIcon, StepsCard, TextLink } from './parts';
import { afterVerifyNext, emailError, formatCountdown, pendingEmail } from './policy';
import { postAuthNext } from './safeNext';
import { s } from './strings';
import { useEmailRequest } from './useAuthActions';
import { useBrowserValue, useCooldown } from './useCooldown';

const verifySteps = (current) => s.verifySteps.map((label, index) => ({
    label,
    status: index < current ? 'done' : index === current ? 'current' : 'upcoming',
}));

/** Resend the verification link with a cooldown; the reply never says if the account exists. */
function useResend() {
    const toast = useToast();
    const cooldown = useCooldown('verify');
    const { send, pending } = useEmailRequest('/api/auth/resend-verification');
    const resend = async (email) => {
        if (cooldown.active) return false;
        const result = await send(email);
        if (result.skipped) return false;
        if (result.ok) {
            toast.success(s.toastResent);
            cooldown.start(60);
            return true;
        }
        toast.error(result.message);
        if (result.retryAfter) cooldown.start(result.retryAfter);
        return false;
    };
    return { resend, pending, cooldown };
}

/** B7.5 "ตรวจสอบอีเมลเพื่อยืนยัน" (after register). Email comes from this tab's sessionStorage. */
export function CheckEmailView() {
    const stored = useBrowserValue(pendingEmail.get, null);
    const [chosen, setEmail] = useState('');
    const email = chosen || stored || '';
    const ready = stored !== null;
    const [typed, setTyped] = useState('');
    const [error, setError] = useState('');
    const { resend, pending, cooldown } = useResend();

    const submitTyped = async (event) => {
        event.preventDefault();
        const problem = emailError(typed);
        setError(problem);
        if (problem) return;
        pendingEmail.set(typed.trim().toLowerCase());
        setEmail(typed.trim().toLowerCase());
        await resend(typed);
    };

    return (
        <AuthLayout aside={<StepsCard steps={verifySteps(1)} label={s.checkEmailTitle} />}>
            <div className="flex flex-col gap-5">
                <StatusIcon />
                <AuthTitle>{s.checkEmailTitle}</AuthTitle>
                {email ? (
                    <>
                        <p className="m-0 flex flex-col text-body-sm text-ink-2">
                            {s.sentTo}
                            <span className="break-all text-body font-semibold text-ink">{email}</span>
                        </p>
                        <Button variant="secondary" size="lg" pill block disabled={cooldown.active} loading={pending} onClick={() => resend(email)}>
                            {cooldown.active ? s.resendEmailIn(formatCountdown(cooldown.remaining)) : s.resendEmail}
                        </Button>
                        <TextLink href={`/register`}>{s.changeEmail}</TextLink>
                    </>
                ) : ready ? (
                    <form onSubmit={submitTyped} noValidate className="flex flex-col gap-4">
                        <EmailField value={typed} onChange={setTyped} error={error} disabled={pending} />
                        <Button type="submit" size="lg" pill block disabled={cooldown.active} loading={pending}>
                            {cooldown.active ? s.resendEmailIn(formatCountdown(cooldown.remaining)) : s.verifyResendSubmit}
                        </Button>
                    </form>
                ) : null}
            </div>
        </AuthLayout>
    );
}

/** /verify-email?status=invalid|expired: resend form + help link. */
export function VerifyProblemView({ status = 'invalid' }) {
    const stored = useBrowserValue(pendingEmail.get, '');
    const [typed, setEmail] = useState(null);
    const email = typed ?? stored;
    const [error, setError] = useState('');
    const { resend, pending, cooldown } = useResend();

    const submit = async (event) => {
        event.preventDefault();
        const problem = emailError(email);
        setError(problem);
        if (problem) return;
        pendingEmail.set(email.trim().toLowerCase());
        await resend(email);
    };

    return (
        <AuthLayout aside={<StepsCard steps={verifySteps(1)} label={s.checkEmailTitle} />}>
            <form onSubmit={submit} noValidate className="flex flex-col gap-5">
                <span aria-hidden="true" className="inline-flex size-14 items-center justify-center rounded-pill bg-warn-soft text-warn-icon">
                    <TriangleAlert size={24} />
                </span>
                <AuthTitle>{status === 'expired' ? s.verifyExpiredTitle : s.verifyInvalidTitle}</AuthTitle>
                <EmailField value={email} onChange={setEmail} error={error} disabled={pending} />
                <Button type="submit" size="lg" pill block disabled={cooldown.active} loading={pending}>
                    {cooldown.active ? s.resendEmailIn(formatCountdown(cooldown.remaining)) : s.verifyResendSubmit}
                </Button>
                <TextLink href="/help">{s.verifyHelp}</TextLink>
            </form>
        </AuthLayout>
    );
}

const START_ICONS = { assessment: ClipboardList, paths: MapPin, courses: BookOpen };

/** B7.6 right panel: "เริ่มที่ไหนดี". */
function StartOptions() {
    return (
        <div className="flex flex-1 items-center justify-center">
            <nav aria-labelledby="welcome-start" className="w-full max-w-[432px] rounded-control border border-line bg-surface p-7 shadow-elev-md">
                <h2 id="welcome-start" className="m-0 text-h4 text-ink">{s.startTitle}</h2>
                <ul className="m-0 mt-4 flex list-none flex-col gap-2 p-0">
                    {s.startOptions.map((option) => {
                        const Icon = START_ICONS[option.icon];
                        return (
                            <li key={option.href}>
                                <Link href={option.href} className={cx('flex items-center gap-3 rounded-control-sm border border-line p-3.5 text-body font-medium text-ink ui-hover:bg-hover', focusRing)}>
                                    <span aria-hidden="true" className="inline-flex size-9 shrink-0 items-center justify-center rounded-control-sm bg-brand-soft text-brand"><Icon size={18} /></span>
                                    <span className="min-w-0 flex-1">{option.label}</span>
                                    <ChevronRight aria-hidden="true" size={18} className="shrink-0 text-ink-3" />
                                </Link>
                            </li>
                        );
                    })}
                </ul>
            </nav>
        </div>
    );
}

/** B7.6 welcome after a verified email. `firstName` only when signed in. */
export function WelcomeView({ firstName = '' }) {
    const back = postAuthNext(useBrowserValue(afterVerifyNext.get, '')) || '';
    return (
        <AuthLayout aside={<StartOptions />}>
            <div className="flex flex-col gap-5">
                <StatusIcon tone="success" />
                <AuthTitle>{s.welcomeTitle(firstName)}</AuthTitle>
                <p className="m-0 text-body-sm text-ink-2">{s.welcomeBody}</p>
                <Link href="/dashboard" className={buttonClasses({ variant: 'primary', size: 'lg', pill: true, block: true })}>{s.goHome}</Link>
                {back ? <Link href={back} onClick={() => afterVerifyNext.set('')} className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true, block: true })}>{s.backToWhereYouWere}</Link> : null}
            </div>
        </AuthLayout>
    );
}
