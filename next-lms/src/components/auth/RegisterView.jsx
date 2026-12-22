'use client';

import { useRef, useState } from 'react';
import Link from 'next/link';
import { Button, Checkbox, Field, Input, cx, useToast } from '@/components/ui';
import { focusRing } from '@/components/ui/cx';
import { apiFetch } from '@/lib/client/apiFetch';
import { clearUser } from '@/lib/auth';
import { registerFailure } from './errors';
import { AuthLayout, AuthTitle, EmailField, GoogleButton, OrDivider, PasswordField, SwitchLine } from './parts';
import { afterVerifyNext, deriveUsername, emailError, fullNameError, passwordError, pendingEmail } from './policy';
import { postAuthNext } from './safeNext';
import { s } from './strings';

const assignLocation = (url) => window.location.assign(url);
const MAX_USERNAME_TRIES = 3;

/** B7.3 right panel: "เริ่มยังไง" numbered steps. */
function HowItWorks() {
    return (
        <div className="flex flex-1 flex-col justify-center">
            <h2 className="m-0 text-h2 text-ink">{s.howTitle}</h2>
            <ol className="m-0 mt-8 flex list-none flex-col p-0">
                {s.howSteps.map((step, index) => (
                    <li key={step} className="relative flex gap-4 pb-14 last:pb-0">
                        {index < s.howSteps.length - 1 ? <span aria-hidden="true" className="absolute left-[17px] top-9 bottom-0 w-0.5 bg-brand-line" /> : null}
                        <span aria-hidden="true" className="relative z-[1] inline-flex size-9 shrink-0 items-center justify-center rounded-pill bg-brand text-body-sm font-semibold text-on-brand">{index + 1}</span>
                        <span className="pt-1 text-h4 text-ink">{step}</span>
                    </li>
                ))}
            </ol>
        </div>
    );
}

/**
 * B7.3 register. Field errors are shown on the field (from the API's field
 * or mapped legacy text). On success: B7.5 "check your email".
 */
export default function RegisterView({ next: rawNext = '', initialEmail = '', navigate = assignLocation }) {
    const toast = useToast();
    const next = postAuthNext(rawNext) || '';
    const [fullName, setFullName] = useState('');
    const [email, setEmail] = useState(initialEmail);
    const [password, setPassword] = useState('');
    const [accepted, setAccepted] = useState(false);
    const [errors, setErrors] = useState({});
    const [pending, setPending] = useState(false);
    const lock = useRef(false);

    const validate = () => ({
        fullName: fullNameError(fullName),
        email: emailError(email),
        password: passwordError(password),
        terms: accepted ? '' : s.errors.termsRequired,
    });

    const submit = async (event) => {
        event.preventDefault();
        if (lock.current) return;
        const found = validate();
        setErrors(found);
        if (Object.values(found).some(Boolean)) return;
        lock.current = true;
        setPending(true);
        try {
            for (let attempt = 0; attempt < MAX_USERNAME_TRIES; attempt += 1) {
                const result = await apiFetch('/api/auth/register', {
                    method: 'POST',
                    body: { username: deriveUsername(email), email: email.trim().toLowerCase(), password, fullName: fullName.trim() },
                    onUnauthorized: () => undefined,
                });
                if (result.ok && result.data?.success) {
                    clearUser();
                    pendingEmail.set(email.trim().toLowerCase());
                    afterVerifyNext.set(next);
                    navigate('/verify-email');
                    return;
                }
                const failure = registerFailure(result);
                if (failure.retryUsername) continue;
                if (failure.kind === 'delivery') {
                    pendingEmail.set(email.trim().toLowerCase());
                    toast.error(failure.message);
                    navigate('/verify-email');
                    return;
                }
                if (failure.field) setErrors((prev) => ({ ...prev, [failure.field]: failure.message }));
                else toast.error(failure.message);
                return;
            }
            toast.error(s.errors.generic);
        } finally {
            lock.current = false;
            setPending(false);
        }
    };

    const blur = (field, check) => () => setErrors((prev) => (prev[field] ? { ...prev, [field]: check() } : prev));

    return (
        <AuthLayout aside={<HowItWorks />}>
            <form onSubmit={submit} noValidate className="flex flex-col gap-4">
                <AuthTitle>{s.registerTitle}</AuthTitle>
                <GoogleButton next={next} />
                <OrDivider />
                <Field label={s.fullName} required error={errors.fullName || undefined}>
                    <Input
                        autoComplete="name"
                        maxLength={100}
                        placeholder={s.fullNamePlaceholder}
                        value={fullName}
                        onChange={(event) => setFullName(event.target.value)}
                        onBlur={blur('fullName', () => fullNameError(fullName))}
                        disabled={pending}
                    />
                </Field>
                <EmailField value={email} onChange={setEmail} error={errors.email} disabled={pending} onBlur={blur('email', () => emailError(email))} />
                <PasswordField
                    value={password}
                    onChange={setPassword}
                    error={errors.password}
                    disabled={pending}
                    autoComplete="new-password"
                    onBlur={blur('password', () => passwordError(password))}
                />
                <Field error={errors.terms || undefined}>
                    <Checkbox
                        checked={accepted}
                        onChange={(event) => {
                            setAccepted(event.target.checked);
                            if (event.target.checked) setErrors((prev) => ({ ...prev, terms: '' }));
                        }}
                        disabled={pending}
                        label={(
                            <span className="text-body-sm text-ink">
                                {s.acceptPrefix}{' '}
                                <Link href="/terms" target="_blank" className={cx('rounded-tag text-brand-strong ui-hover:underline', focusRing)}>{s.terms}</Link>
                                {' '}{s.and}{' '}
                                <Link href="/privacy" target="_blank" className={cx('rounded-tag text-brand-strong ui-hover:underline', focusRing)}>{s.privacy}</Link>
                            </span>
                        )}
                    />
                </Field>
                <Button type="submit" size="lg" pill block loading={pending}>{s.registerSubmit}</Button>
                <SwitchLine text={s.haveAccount} href={next ? `/login?next=${encodeURIComponent(next)}` : '/login'} label={s.goLogin} />
            </form>
        </AuthLayout>
    );
}
