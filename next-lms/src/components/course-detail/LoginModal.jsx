'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Eye, EyeOff } from 'lucide-react';
import { Button, Field, Input, Modal, buttonClasses, cx, useToast } from '@/components/ui';
import Cover from '@/components/ui/Cover';
import { focusRing } from '@/components/ui/cx';
import { apiFetch } from '@/lib/client/apiFetch';
import { saveUser } from '@/lib/auth';
import { safeNextPath } from './safeNext';
import { s } from './strings';

/** Thai text for a failed POST /api/auth/login (the API answers in English). */
export function loginFailureMessage(result) {
    const status = Number(result?.status) || 0;
    if (status === 401) return s.loginInvalid;
    if (status === 403 && result?.error?.code === 'EMAIL_NOT_VERIFIED') return s.loginUnverified;
    if (status === 429) return s.loginRateLimited;
    if (status === 400) return s.loginRequired;
    return result?.error?.message || s.loginInvalid;
}

/**
 * "เข้าสู่ระบบเพื่อลงทะเบียน" (Figma 460:14232) for an anonymous visitor who
 * pressed enrol. On success the page reloads at `nextPath` (validated
 * same-site path, `/courses/[id]?enroll=1`) so the server renders the
 * signed-in card and the enrol confirm opens.
 */
const assignLocation = (url) => window.location.assign(url);

export default function LoginModal({ open, onClose, course, nextPath, navigate = assignLocation }) {
    const toast = useToast();
    const [email, setEmail] = useState('');
    const [password, setPassword] = useState('');
    const [reveal, setReveal] = useState(false);
    const [pending, setPending] = useState(false);
    const target = safeNextPath(nextPath, `/courses/${Number(course?.id) || ''}`) || '/courses';
    const encoded = encodeURIComponent(target);

    const submit = async (event) => {
        event.preventDefault();
        if (pending) return;
        if (!email.trim() || !password) {
            toast.error(s.loginRequired);
            return;
        }
        setPending(true);
        const result = await apiFetch('/api/auth/login', {
            method: 'POST',
            body: { username: email.trim(), password, rememberMe: false },
            onUnauthorized: () => undefined,
        });
        if (result.ok && result.data?.success) {
            // Legacy client cache still read by the old pages (same as /login).
            if (result.data.user) saveUser(result.data.user, { remember: false });
            navigate(target);
            return;
        }
        setPending(false);
        toast.error(loginFailureMessage(result));
    };

    return (
        <Modal open={open} onClose={onClose} title={s.loginTitle} size="sm" dismissible={!pending}>
            <form onSubmit={submit} noValidate className="flex flex-col gap-4">
                <div className="flex items-center gap-3 rounded-control-sm bg-subtle p-2.5">
                    <Cover src={course?.coverUrl} sizes="64px" className="h-9 w-16 shrink-0 rounded-tag" />
                    <div className="flex min-w-0 flex-col">
                        <span className="text-caption text-ink-3">{s.loginCourseLabel}</span>
                        <span className="truncate text-body font-semibold text-ink">{course?.title}</span>
                    </div>
                </div>

                <a
                    href={`/api/auth/google/start?next=${encoded}&rm=0`}
                    className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true, block: true })}
                >
                    {s.loginGoogle}
                </a>

                <div className="flex items-center gap-3 text-caption text-ink-3" aria-hidden="true">
                    <span className="h-px flex-1 bg-line" />
                    {s.loginOr}
                    <span className="h-px flex-1 bg-line" />
                </div>

                <Field label={s.loginEmail} required>
                    <Input
                        type="text"
                        inputMode="email"
                        autoComplete="username"
                        maxLength={254}
                        placeholder={s.loginEmailPlaceholder}
                        value={email}
                        onChange={(event) => setEmail(event.target.value)}
                        disabled={pending}
                    />
                </Field>
                <Field label={s.loginPassword} required>
                    <div className="relative">
                        <Input
                            type={reveal ? 'text' : 'password'}
                            autoComplete="current-password"
                            maxLength={200}
                            value={password}
                            onChange={(event) => setPassword(event.target.value)}
                            disabled={pending}
                            className="pr-12"
                        />
                        <button
                            type="button"
                            onClick={() => setReveal((value) => !value)}
                            aria-label={reveal ? s.hidePassword : s.showPassword}
                            aria-pressed={reveal}
                            className={cx('absolute right-1 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-control-sm text-ink-icon ui-hover:bg-hover', focusRing)}
                        >
                            {reveal ? <EyeOff aria-hidden="true" size={18} /> : <Eye aria-hidden="true" size={18} />}
                        </button>
                    </div>
                </Field>

                <Button type="submit" size="lg" pill block loading={pending}>
                    {s.loginSubmit}
                </Button>
                <p className="m-0 text-center text-body text-ink-2">
                    {s.loginNoAccount}{' '}
                    <Link href={`/register?next=${encoded}`} className={cx('font-semibold text-brand-strong rounded-tag', focusRing)}>
                        {s.loginRegister}
                    </Link>
                </p>
            </form>
        </Modal>
    );
}
