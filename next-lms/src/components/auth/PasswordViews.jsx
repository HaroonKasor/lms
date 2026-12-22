'use client';

import { useId, useRef, useState } from 'react';
import Link from 'next/link';
import { TriangleAlert } from 'lucide-react';
import { Button, buttonClasses, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/client/apiFetch';
import { clearUser } from '@/lib/auth';
import { resetFailure } from './errors';
import { AuthLayout, AuthTitle, EmailField, PasswordChecklist, PasswordField, StatusIcon, StepsCard, SwitchLine, TextLink } from './parts';
import { emailError, formatCountdown, passwordError } from './policy';
import { s } from './strings';
import { useEmailRequest } from './useAuthActions';
import { useCooldown } from './useCooldown';

const resetSteps = (current) => s.resetSteps.map((label, index) => ({
    label,
    status: index < current ? 'done' : index === current ? 'current' : 'upcoming',
}));

/**
 * B8.1 forgot → B8.3 check inbox. The API answers the same for every email,
 * and so does this screen (no account enumeration).
 */
export function ForgotView() {
    const toast = useToast();
    const [email, setEmail] = useState('');
    const [error, setError] = useState('');
    const [sentTo, setSentTo] = useState('');
    const cooldown = useCooldown('forgot');
    const { send, pending } = useEmailRequest('/api/auth/forgot-password');

    const request = async (address) => {
        const result = await send(address);
        if (result.skipped) return;
        if (result.ok) {
            setSentTo(address.trim().toLowerCase());
            cooldown.start(60);
            return;
        }
        if (result.field) setError(result.message);
        else toast.error(result.message);
        if (result.retryAfter) cooldown.start(result.retryAfter);
    };

    const submit = async (event) => {
        event.preventDefault();
        const problem = emailError(email);
        setError(problem);
        if (problem) return;
        await request(email);
    };

    if (sentTo) {
        return (
            <AuthLayout aside={<StepsCard steps={resetSteps(1)} label={s.forgotTitle} />}>
                <div className="flex flex-col gap-5">
                    <StatusIcon />
                    <AuthTitle>{s.checkInboxTitle}</AuthTitle>
                    <p className="m-0 flex flex-col gap-3 text-body-sm text-ink-2">
                        {s.checkInboxBody}
                        <span className="break-all text-body font-semibold text-ink">{sentTo}</span>
                    </p>
                    <Button variant="secondary" size="lg" pill block disabled={cooldown.active} loading={pending} onClick={() => request(sentTo)}>
                        {cooldown.active ? s.sendAgainIn(formatCountdown(cooldown.remaining)) : s.sendAgain}
                    </Button>
                    <TextLink onClick={() => { setEmail(sentTo); setSentTo(''); }}>{s.changeEmail}</TextLink>
                </div>
            </AuthLayout>
        );
    }

    return (
        <AuthLayout aside={<StepsCard steps={resetSteps(0)} label={s.forgotTitle} />}>
            <form onSubmit={submit} noValidate className="flex flex-col gap-5">
                <AuthTitle>{s.forgotTitle}</AuthTitle>
                <EmailField value={email} onChange={setEmail} error={error} disabled={pending} />
                <Button type="submit" size="lg" pill block disabled={cooldown.active} loading={pending}>
                    {cooldown.active ? s.sendAgainIn(formatCountdown(cooldown.remaining)) : s.forgotSubmit}
                </Button>
                <SwitchLine text={s.remembered} href="/login" label={s.goLogin} />
            </form>
        </AuthLayout>
    );
}

/**
 * B8.6 set a new password (live policy checklist) → B8.9 done. The reset
 * bumps tokenVersion server-side, so every session is gone: the old pages'
 * cached user is cleared too. The token never leaves this form except in
 * the POST body.
 */
export function ResetView({ token = '' }) {
    const toast = useToast();
    const [password, setPassword] = useState('');
    const [error, setError] = useState('');
    const [state, setState] = useState(token ? 'form' : 'badLink');
    const [pending, setPending] = useState(false);
    const lock = useRef(false);
    const checklistId = useId();

    const submit = async (event) => {
        event.preventDefault();
        if (lock.current) return;
        const problem = passwordError(password);
        setError(problem);
        if (problem) return;
        lock.current = true;
        setPending(true);
        try {
            const result = await apiFetch('/api/auth/reset-password', {
                method: 'POST',
                body: { token, password, confirmPassword: password },
                onUnauthorized: () => undefined,
            });
            if (result.ok && result.data?.success) {
                clearUser();
                setPassword('');
                setState('done');
                return;
            }
            const failure = resetFailure(result);
            if (failure.kind === 'badLink') setState('badLink');
            else if (failure.field) setError(failure.message);
            else toast.error(failure.message);
        } finally {
            lock.current = false;
            setPending(false);
        }
    };

    if (state === 'done') {
        return (
            <AuthLayout aside={<StepsCard steps={resetSteps(3)} label={s.resetTitle} />}>
                <div className="flex flex-col gap-5">
                    <StatusIcon tone="success" />
                    <AuthTitle>{s.resetDoneTitle}</AuthTitle>
                    <p className="m-0 flex flex-col text-body-sm text-ink-2">
                        {s.resetDoneBody.map((line) => <span key={line}>{line}</span>)}
                    </p>
                    <Link href="/login" className={buttonClasses({ variant: 'primary', size: 'lg', pill: true, block: true })}>{s.goLogin}</Link>
                </div>
            </AuthLayout>
        );
    }

    if (state === 'badLink') {
        return (
            <AuthLayout aside={<StepsCard steps={resetSteps(2)} label={s.resetTitle} />}>
                <div className="flex flex-col gap-5">
                    <span aria-hidden="true" className="inline-flex size-14 items-center justify-center rounded-pill bg-warn-soft text-warn-icon">
                        <TriangleAlert size={24} />
                    </span>
                    <AuthTitle>{s.resetLinkBadTitle}</AuthTitle>
                    <p className="m-0 text-body-sm text-ink-2">{s.errors.resetLinkInvalid}</p>
                    <Link href="/forgot-password" className={buttonClasses({ variant: 'primary', size: 'lg', pill: true, block: true })}>{s.requestNewLink}</Link>
                </div>
            </AuthLayout>
        );
    }

    return (
        <AuthLayout aside={<StepsCard steps={resetSteps(2)} label={s.resetTitle} />}>
            <form onSubmit={submit} noValidate className="flex flex-col gap-5">
                <AuthTitle>{s.resetTitle}</AuthTitle>
                <PasswordField
                    label={s.newPassword}
                    value={password}
                    onChange={(value) => {
                        setPassword(value);
                        if (error) setError('');
                    }}
                    error={error}
                    disabled={pending}
                    autoComplete="new-password"
                    describedBy={password ? checklistId : undefined}
                />
                <PasswordChecklist password={password} id={checklistId} />
                <Button type="submit" size="lg" pill block loading={pending}>{s.resetSubmit}</Button>
            </form>
        </AuthLayout>
    );
}
