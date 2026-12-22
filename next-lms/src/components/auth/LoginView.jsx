'use client';

import { useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { MailWarning, TriangleAlert } from 'lucide-react';
import { Button, Checkbox, cx, useToast } from '@/components/ui';
import { focusRing } from '@/components/ui/cx';
import { clearUser } from '@/lib/auth';
import { googleErrorMessage } from './errors';
import LoginCarousel, { ContinueIllustration } from './LoginCarousel';
import { AuthLayout, AuthTitle, EmailField, GoogleButton, OrDivider, PasswordField, SwitchLine } from './parts';
import { emailError, formatCountdown } from './policy';
import { postAuthNext } from './safeNext';
import { s } from './strings';
import { defaultLanding, useEmailRequest, useLogin } from './useAuthActions';
import { useCooldown } from './useCooldown';

const assignLocation = (url) => window.location.assign(url);

/** "ยังไม่ได้ยืนยันอีเมล" box with a resend action and its cooldown. */
export function UnverifiedNotice({ email }) {
    const toast = useToast();
    const cooldown = useCooldown('verify');
    const { send, pending } = useEmailRequest('/api/auth/resend-verification');
    const canSend = !emailError(email);
    const resend = async () => {
        if (cooldown.active || !canSend) return;
        const result = await send(email);
        if (result.skipped) return;
        if (result.ok) {
            toast.success(s.toastVerificationSent);
            cooldown.start(60);
        } else {
            toast.error(result.message);
            if (result.retryAfter) cooldown.start(result.retryAfter);
        }
    };
    return (
        <div role="status" className="flex flex-col gap-3 rounded-control-sm border border-warn bg-warn-soft p-3 text-body-sm text-ink">
            <div className="flex items-start gap-2.5">
                <MailWarning aria-hidden="true" size={18} className="mt-px shrink-0 text-warn-icon" />
                <div className="flex min-w-0 flex-col">
                    <span className="font-semibold">{s.unverifiedTitle}</span>
                    <span>{s.unverifiedBody}</span>
                </div>
            </div>
            {canSend ? (
                <Button variant="secondary" size="sm" pill disabled={cooldown.active} loading={pending} onClick={resend} className="w-fit">
                    {cooldown.active ? s.resendIn(formatCountdown(cooldown.remaining)) : s.resendVerification}
                </Button>
            ) : null}
        </div>
    );
}

/** B7.7 warning box ("เซสชันหมดอายุ / เข้าสู่ระบบอีกครั้งเพื่อทำต่อ"). */
export function ExpiredNotice() {
    return (
        <div role="status" className="flex items-start gap-3 rounded-control-sm border border-warn bg-warn-soft p-3 text-body-sm text-ink">
            <TriangleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-warn-icon" />
            <div className="flex min-w-0 flex-col">
                <span>{s.expiredTitle}</span>
                <span>{s.expiredBody}</span>
            </div>
        </div>
    );
}

/**
 * The sign-in form shared by B7.1 and B7.7 (page and modal).
 * `onSignedIn(user)` decides where to go; errors go to toasts, except the
 * unverified state, which needs its resend action.
 */
export function SignInForm({ variant = 'login', next = '', initialEmail = '', onSignedIn, otherAccount, showTitle = true }) {
    const toast = useToast();
    const { login, pending } = useLogin();
    const [identifier, setIdentifier] = useState(initialEmail);
    const [password, setPassword] = useState('');
    const [remember, setRemember] = useState(false);
    const [errors, setErrors] = useState({});
    const [unverified, setUnverified] = useState(false);
    const relogin = variant === 'relogin';

    const submit = async (event) => {
        event.preventDefault();
        const nextErrors = {
            identifier: identifier.trim() ? '' : s.errors.emailRequired,
            password: password ? '' : s.errors.passwordRequired,
        };
        setErrors(nextErrors);
        if (nextErrors.identifier || nextErrors.password) return;
        const result = await login({ identifier, password, remember });
        if (result.skipped) return;
        if (result.ok) {
            setPassword('');
            onSignedIn?.(result.user);
            return;
        }
        setPassword('');
        setUnverified(result.kind === 'unverified');
        if (result.kind !== 'unverified') toast.error(result.message);
    };

    return (
        <form onSubmit={submit} noValidate className="flex flex-col gap-4">
            {relogin ? <ExpiredNotice /> : null}
            {showTitle ? <AuthTitle as={relogin ? 'h2' : 'h1'}>{relogin ? s.reloginTitle : s.loginTitle}</AuthTitle> : null}
            {unverified ? <UnverifiedNotice email={identifier.trim()} /> : null}
            {!relogin ? (
                <>
                    <GoogleButton next={next} remember={remember} />
                    <OrDivider />
                </>
            ) : null}
            <EmailField
                value={identifier}
                onChange={(value) => {
                    setIdentifier(value);
                    setUnverified(false);
                }}
                error={errors.identifier}
                disabled={pending}
            />
            <PasswordField value={password} onChange={setPassword} error={errors.password} disabled={pending} />
            {!relogin ? (
                <div className="flex items-center justify-between gap-3">
                    <Checkbox label={s.rememberMe} checked={remember} onChange={(event) => setRemember(event.target.checked)} disabled={pending} />
                    <Link href="/forgot-password" className={cx('rounded-tag text-body font-medium text-brand-strong ui-hover:underline', focusRing)}>
                        {s.forgotLink}
                    </Link>
                </div>
            ) : null}
            <Button type="submit" size="lg" pill block loading={pending}>
                {relogin ? s.reloginSubmit : s.loginSubmit}
            </Button>
            {relogin ? (
                <p className="m-0 text-center text-body text-ink-2">
                    {s.notYou}{' '}
                    <button type="button" onClick={otherAccount} className={cx('rounded-tag font-semibold text-brand-strong ui-hover:underline', focusRing)}>
                        {s.otherAccount}
                    </button>
                </p>
            ) : (
                <SwitchLine text={s.noAccount} href={next ? `/register?next=${encodeURIComponent(next)}` : '/register'} label={s.registerFree} />
            )}
        </form>
    );
}

/**
 * /login (B7.1), and B7.7 when IdleSessionGuard sends `?timeout=1`.
 * `next` was validated on the server (safeNextPath); it is checked again by
 * the caller of `navigate`, never trusted from the URL here.
 */
export default function LoginView({ next: rawNext = '', timeout = false, googleError = '', loggedOut = false, navigate = assignLocation }) {
    const toast = useToast();
    const next = postAuthNext(rawNext) || '';
    const announced = useRef(false);

    useEffect(() => {
        if (announced.current) return;
        announced.current = true;
        if (loggedOut) clearUser();
        const message = googleErrorMessage(googleError);
        if (message) toast.error(message);
        else if (loggedOut) toast.success(s.toastLoggedOut);
    }, [googleError, loggedOut, toast]);

    const done = (user) => navigate(next || defaultLanding(user?.role));
    const otherAccount = () => {
        clearUser();
        navigate(next ? `/login?next=${encodeURIComponent(next)}` : '/login');
    };

    if (timeout) {
        return (
            <AuthLayout aside={<div className="flex flex-1 items-center justify-center"><ContinueIllustration /></div>}>
                <h1 className="sr-only">{s.reloginTitle}</h1>
                <SignInForm variant="relogin" next={next} onSignedIn={done} otherAccount={otherAccount} />
            </AuthLayout>
        );
    }
    return (
        <AuthLayout aside={<LoginCarousel />}>
            <SignInForm next={next} onSignedIn={done} />
        </AuthLayout>
    );
}
