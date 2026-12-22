'use client';

import { useRef, useState } from 'react';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui';
import { apiFetch } from '@/lib/client/apiFetch';
import { clearUser } from '@/lib/auth';
import { changePasswordFailure } from './errors';
import { AuthLayout, AuthTitle, PasswordField } from './parts';
import { passwordError } from './policy';
import { s } from './strings';

const quiet401 = () => undefined;

/** Field → Thai error ({} when the three fields are fine). */
export function validateForcedChange({ current, next, confirm }) {
    const errors = {};
    if (!current) errors.current = s.errors.currentRequired;
    const policy = passwordError(next);
    if (policy) errors.next = policy;
    else if (current && next === current) errors.next = s.errors.sameAsCurrent;
    if (!confirm) errors.confirm = s.errors.confirmRequired;
    else if (!errors.next && confirm !== next) errors.confirm = s.errors.confirmMismatch;
    return errors;
}

/**
 * Forced password change. The proxy sends a session marked "must change
 * password" here and answers every other page with a redirect and every
 * other API with 403, so this screen calls only POST /api/me/password and
 * POST /api/auth/logout. The server reissues the session cookie without the
 * mark, and a full page load then continues to `next` (already validated on
 * the server) so the proxy sees the new cookie.
 */
const goTo = (url) => window.location.replace(url);

export default function ForcedChangeView({ next, navigate = goTo }) {
    const [values, setValues] = useState({ current: '', next: '', confirm: '' });
    const [errors, setErrors] = useState({});
    const [formError, setFormError] = useState('');
    const [pending, setPending] = useState(false);
    const [done, setDone] = useState(false);
    const [leaving, setLeaving] = useState(false);
    const lock = useRef(false);

    const set = (key) => (value) => {
        setValues((prev) => ({ ...prev, [key]: value }));
        setErrors((prev) => (prev[key] ? { ...prev, [key]: undefined } : prev));
        setFormError('');
    };

    const submit = async (event) => {
        event.preventDefault();
        if (lock.current || done) return;
        const found = validateForcedChange(values);
        setErrors(found);
        setFormError('');
        if (Object.values(found).some(Boolean)) return;
        lock.current = true;
        setPending(true);
        try {
            const result = await apiFetch('/api/me/password', { method: 'POST', body: { currentPassword: values.current, newPassword: values.next } });
            if (result.ok) {
                setValues({ current: '', next: '', confirm: '' });
                setDone(true);
                navigate(next);
                return;
            }
            const failure = changePasswordFailure(result);
            if (failure.field) setErrors({ [failure.field]: failure.message });
            else setFormError(failure.message);
        } finally {
            lock.current = false;
            setPending(false);
        }
    };

    const logout = async () => {
        if (leaving) return;
        setLeaving(true);
        const result = await apiFetch('/api/auth/logout', { method: 'POST', onUnauthorized: quiet401 });
        if (!result.ok && result.status !== 401) {
            setLeaving(false);
            setFormError(result.error?.message || s.forcedLogoutFailed);
            return;
        }
        clearUser();
        navigate('/login?loggedOut=1');
    };

    return (
        <AuthLayout
            headerEnd={
                <Button variant="ghost" size="sm" leadingIcon={LogOut} loading={leaving} onClick={logout}>
                    {s.forcedLogout}
                </Button>
            }
        >
            <form onSubmit={submit} noValidate className="flex flex-col gap-5">
                <AuthTitle>{s.forcedTitle}</AuthTitle>
                <PasswordField label={s.currentPassword} value={values.current} onChange={set('current')} error={errors.current} disabled={pending || done} autoComplete="current-password" />
                <PasswordField label={s.newPassword} value={values.next} onChange={set('next')} error={errors.next} disabled={pending || done} autoComplete="new-password" />
                <PasswordField label={s.confirmNewPassword} value={values.confirm} onChange={set('confirm')} error={errors.confirm} disabled={pending || done} autoComplete="new-password" />
                {formError ? (
                    <p role="alert" className="m-0 rounded-panel border border-danger-line bg-danger-soft px-4 py-3 text-body-sm text-danger-ink">
                        {formError}
                    </p>
                ) : null}
                {done ? (
                    <p role="status" className="m-0 rounded-panel border border-line bg-success-soft px-4 py-3 text-body-sm text-success-ink">
                        {s.forcedDone}
                    </p>
                ) : null}
                <Button type="submit" size="lg" pill block loading={pending || done}>
                    {s.forcedSubmit}
                </Button>
            </form>
        </AuthLayout>
    );
}
