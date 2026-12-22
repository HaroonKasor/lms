'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Check, LogOut, Unlink } from 'lucide-react';
import { Button, ConfirmDialog, cx, useToast } from '@/components/ui';
import { PasswordField } from '@/components/auth/parts';
import { s as authStrings } from '@/components/auth/strings';
import { clearUser } from '@/lib/auth';
import { apiFetch } from '@/lib/client/apiFetch';
import { Card, useProfile } from './ProfileFrame';
import SectionState from './SectionState';
import { newPasswordRules, passwordFormErrors, passwordStrength, unlinkGoogleErrorText } from './rules';
import { p } from './strings';

const STRENGTH_TONE = ['bg-danger', 'bg-warn', 'bg-brand', 'bg-success'];
const STRENGTH_TEXT = ['text-danger-ink', 'text-warn-ink', 'text-brand-strong', 'text-success-ink'];

/** Strength bar + the B9.4 checklist (registration policy + not email + not the current one). */
function Checklist({ password, email, current }) {
    if (!password) return null;
    const rules = newPasswordRules(password, { email, current });
    const level = passwordStrength(password);
    return (
        <div className="flex flex-col gap-2">
            <div className="flex items-center gap-3 sm:max-w-[calc(50%-0.5rem)]">
                <div aria-hidden="true" className="grid flex-1 grid-cols-4 gap-1.5">
                    {[0, 1, 2, 3].map((n) => (
                        <span key={n} className={cx('h-1 rounded-pill', n <= level ? STRENGTH_TONE[level] : 'bg-muted')} />
                    ))}
                </div>
                <span className={cx('shrink-0 text-caption font-medium', STRENGTH_TEXT[level])}>{authStrings.strengthText(authStrings.strength[level])}</span>
            </div>
            <ul aria-live="polite" className="m-0 flex list-none flex-col gap-1.5 p-0">
                {rules.map((rule) => (
                    <li key={rule.id} className={cx('flex items-center gap-2 text-body-sm', rule.met ? 'text-ink' : 'text-ink-2')}>
                        <span aria-hidden="true" className={cx('inline-flex size-4 shrink-0 items-center justify-center rounded-pill border', rule.met ? 'border-success bg-success-soft text-success' : 'border-line-input')}>
                            {rule.met ? <Check size={11} strokeWidth={3} /> : null}
                        </span>
                        {rule.label}
                        <span className="sr-only"> ({rule.met ? p.ruleMet : p.ruleNotMet})</span>
                    </li>
                ))}
            </ul>
        </div>
    );
}

function PasswordCard({ email }) {
    const toast = useToast();
    const [values, setValues] = useState({ current: '', next: '', confirm: '' });
    const [touched, setTouched] = useState(false);
    const [serverErrors, setServerErrors] = useState({});
    const [saving, setSaving] = useState(false);
    const errors = passwordFormErrors(values, { email });
    const shown = { ...(touched ? errors : {}), ...Object.fromEntries(Object.entries(serverErrors).filter(([, text]) => text)) };

    const set = (key) => (value) => {
        setValues((prev) => ({ ...prev, [key]: value }));
        setServerErrors((prev) => ({ ...prev, [key]: undefined }));
    };

    const submit = async (event) => {
        event.preventDefault();
        setTouched(true);
        if (Object.keys(errors).length || saving) return;
        setSaving(true);
        const result = await apiFetch('/api/me/password', { method: 'POST', body: { currentPassword: values.current, newPassword: values.next } });
        setSaving(false);
        if (result.ok) {
            setValues({ current: '', next: '', confirm: '' });
            setTouched(false);
            toast.success(p.passwordChanged);
            return;
        }
        const code = result.error?.code;
        // The backend's Thai text names the exact problem; it wins.
        if (code === 'WRONG_PASSWORD') setServerErrors({ current: result.error.message });
        else if (code === 'INVALID_PASSWORD') setServerErrors({ next: result.error.message });
        else toast.error(result.status === 429 ? p.rateLimited : result.error?.message || p.failed);
    };

    return (
        <Card title={p.passwordTitle} titleId="password-title">
            <form onSubmit={submit} noValidate className="flex flex-col gap-5">
                <div className="sm:max-w-[calc(50%-0.5rem)]">
                    <PasswordField label={p.currentPassword} value={values.current} onChange={set('current')} error={shown.current} disabled={saving} autoComplete="current-password" />
                </div>
                <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
                    <PasswordField label={p.newPassword} value={values.next} onChange={set('next')} error={shown.next} disabled={saving} autoComplete="new-password" />
                    <PasswordField label={p.confirmPassword} value={values.confirm} onChange={set('confirm')} error={shown.confirm} disabled={saving} autoComplete="new-password" />
                </div>
                <Checklist password={values.next} email={email} current={values.current} />
                <div className="flex justify-end">
                    <Button type="submit" size="lg" pill loading={saving}>
                        {p.changePassword}
                    </Button>
                </div>
            </form>
        </Card>
    );
}

function GoogleCard({ profile }) {
    const { update } = useProfile();
    const toast = useToast();
    const [open, setOpen] = useState(false);
    const email = profile.email;

    // The API refuses while Google is the only way in (409 PASSWORD_REQUIRED); the coded text explains it.
    const unlink = async () => {
        const result = await apiFetch('/api/me/auth/google', { method: 'DELETE' });
        if (!result.ok) {
            setOpen(false);
            toast.error(unlinkGoogleErrorText(result));
            return;
        }
        setOpen(false);
        toast.success(p.googleUnlinked);
        update({ ...profile, authMethods: { ...(profile.authMethods || {}), ...(result.data?.authMethods || { google: false }) } });
    };

    return (
        <Card
            title={p.googleTitle}
            titleId="google-title"
            action={
                <Button variant="secondary" leadingIcon={Unlink} onClick={() => setOpen(true)}>
                    {p.googleUnlink}
                </Button>
            }
        >
            <div className="flex items-center gap-3">
                <span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-control-sm bg-subtle">
                    <img src="/brand/google-g.svg" alt="" width={20} height={20} />
                </span>
                <div className="flex min-w-0 flex-col">
                    <span className="break-all text-body font-medium text-ink">{email}</span>
                    <span className="text-caption text-ink-3">{p.googleConnected}</span>
                </div>
            </div>
            <ConfirmDialog
                open={open}
                tone="danger"
                icon={Unlink}
                title={p.googleUnlinkTitle}
                details={[{ label: p.googleTitle, value: email }]}
                warning={p.googleUnlinkWarn}
                confirmLabel={p.googleUnlink}
                cancelLabel={p.cancel}
                onCancel={() => setOpen(false)}
                onConfirm={unlink}
            />
        </Card>
    );
}

function SignOutEverywhereCard() {
    const router = useRouter();
    const toast = useToast();
    const [open, setOpen] = useState(false);

    const confirm = async () => {
        const result = await apiFetch('/api/me/sign-out-everywhere', { method: 'POST' });
        if (!result.ok && result.status !== 401) {
            toast.error(result.status === 429 ? p.rateLimited : result.error?.message || p.failed);
            return;
        }
        setOpen(false);
        clearUser(); // the legacy client cache of the old pages
        router.replace('/login?loggedOut=1');
        router.refresh();
    };

    return (
        <Card
            title={p.devicesTitle}
            titleId="devices-title"
            action={
                <Button variant="secondary" leadingIcon={LogOut} onClick={() => setOpen(true)}>
                    {p.signOutAll}
                </Button>
            }
        >
            <ConfirmDialog
                open={open}
                tone="danger"
                icon={LogOut}
                title={p.signOutAllTitle}
                warning={p.signOutAllWarning}
                confirmLabel={p.signOutAll}
                cancelLabel={p.cancel}
                onCancel={() => setOpen(false)}
                onConfirm={confirm}
            />
        </Card>
    );
}

/** B9.4 ความปลอดภัย: password (password accounts), Google (when linked), sign out everywhere. */
export default function SecuritySection() {
    return (
        <SectionState>
            {(profile) => (
                <>
                    {profile.authMethods?.password ? <PasswordCard email={profile.email} /> : null}
                    {profile.authMethods?.google ? <GoogleCard profile={profile} /> : null}
                    <SignOutEverywhereCard />
                </>
            )}
        </SectionState>
    );
}
