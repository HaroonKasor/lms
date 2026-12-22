'use client';

import { useState } from 'react';
import { CircleMinus, Download, Eye, EyeOff, TriangleAlert, UserX } from 'lucide-react';
import { Button, ConfirmDialog, Field, Input, cx, useToast } from '@/components/ui';
import { focusRing } from '@/components/ui/cx';
import { s as authStrings } from '@/components/auth/strings';
import { clearUser } from '@/lib/auth';
import { apiFetch, normaliseError } from '@/lib/client/apiFetch';
import { Card, useProfile } from './ProfileFrame';
import SectionState from './SectionState';
import { closeAccountBody, exportFileName } from './rules';
import { p } from './strings';

function Row({ title, hint, action }) {
    return (
        <div className="flex flex-wrap items-center gap-4">
            <div className="flex min-w-0 flex-1 basis-60 flex-col gap-0.5">
                <span className="text-body font-medium text-ink">{title}</span>
                <span className="text-caption text-ink-3">{hint}</span>
            </div>
            {action}
        </div>
    );
}

/** POST /api/me/data-export → the JSON attachment, saved with the server's file name. */
function ExportCard() {
    const toast = useToast();
    const [busy, setBusy] = useState(false);

    const download = async () => {
        if (busy) return;
        setBusy(true);
        try {
            const response = await fetch('/api/me/data-export', { method: 'POST', credentials: 'same-origin', headers: { Accept: 'application/json' } });
            if (!response.ok) {
                let body = null;
                try {
                    body = await response.json();
                } catch {
                    body = null;
                }
                const error = normaliseError(response.status, body);
                toast.error(response.status === 429 ? p.rateLimited : error.message || p.exportFailed);
                return;
            }
            const blob = await response.blob();
            const url = URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = exportFileName(response.headers.get('content-disposition'));
            document.body.appendChild(link);
            link.click();
            link.remove();
            setTimeout(() => URL.revokeObjectURL(url), 1000);
            toast.success(p.downloaded);
        } catch {
            toast.error(p.exportFailed);
        } finally {
            setBusy(false);
        }
    };

    return (
        <Card title={p.exportTitle} titleId="export-title">
            <Row
                title={p.exportRow}
                hint={p.exportHint}
                action={
                    <Button variant="secondary" leadingIcon={Download} loading={busy} onClick={download}>
                        {p.download}
                    </Button>
                }
            />
        </Card>
    );
}

/**
 * The password box of B9.7. Marked required for the eye (the *), but not
 * `required` for the browser: ConfirmDialog's form would otherwise show the
 * browser's own (English) bubble instead of our Thai field error.
 */
function ConfirmPassword({ value, onChange, error }) {
    const [reveal, setReveal] = useState(false);
    return (
        <Field label={p.closePassword} required error={error || undefined}>
            <div className="relative">
                <Input
                    type={reveal ? 'text' : 'password'}
                    required={false}
                    autoComplete="current-password"
                    maxLength={200}
                    value={value}
                    onChange={(event) => onChange(event.target.value)}
                    className="pr-12"
                />
                <button
                    type="button"
                    onClick={() => setReveal((on) => !on)}
                    aria-label={reveal ? authStrings.hidePassword : authStrings.showPassword}
                    aria-pressed={reveal}
                    className={cx('absolute right-1 top-1/2 inline-flex size-9 -translate-y-1/2 items-center justify-center rounded-control-sm text-ink-icon ui-hover:bg-hover', focusRing)}
                >
                    {reveal ? <EyeOff aria-hidden="true" size={18} /> : <Eye aria-hidden="true" size={18} />}
                </button>
            </div>
        </Field>
    );
}

/**
 * B9.7 with the owner's wording: "ปิดบัญชี", never "ลบ". Password accounts
 * confirm with the password; Google-only accounts type "ปิดบัญชี".
 */
export function CloseAccountDialog({ open, profile, onCancel, onClosed }) {
    const toast = useToast();
    const [value, setValue] = useState('');
    const [error, setError] = useState(null);
    const usesPassword = Boolean(profile.authMethods?.password);

    const cancel = () => {
        setValue('');
        setError(null);
        onCancel();
    };

    const confirm = async () => {
        // Google-only: ConfirmDialog keeps the button disabled until the typed
        // text equals "ปิดบัญชี", so reaching here means it was typed.
        const body = closeAccountBody(profile.authMethods, usesPassword ? value : p.closePhrase);
        if (!body) {
            if (usesPassword) setError(p.closePasswordRequired);
            return;
        }
        const result = await apiFetch('/api/me/close-account', { method: 'POST', body });
        if (result.ok) {
            setValue('');
            clearUser(); // the legacy client cache of the old pages
            onClosed();
            return;
        }
        // A wrong password is a field error; anything else (including a refused
        // phrase for Google-only accounts) is a toast with the backend's text.
        if (usesPassword && result.error?.code === 'WRONG_PASSWORD') setError(result.error.message);
        else toast.error(result.status === 429 ? p.rateLimited : result.error?.message || p.failed);
    };

    return (
        <ConfirmDialog
            open={open}
            tone="danger"
            icon={UserX}
            title={p.closeDialogTitle}
            details={[{ label: p.closeAccount, value: profile.email }]}
            confirmLabel={p.closeConfirm}
            cancelLabel={p.cancel}
            confirmText={usesPassword ? undefined : p.closePhrase}
            onCancel={cancel}
            onConfirm={confirm}
        >
            <div className="flex flex-col gap-2">
                <p className="m-0 text-caption text-ink-3">{p.closeWhat}</p>
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    {p.closeEffects.map((line) => (
                        <li key={line} className="flex items-start gap-2 text-body text-ink">
                            <CircleMinus aria-hidden="true" size={16} className="mt-[3px] shrink-0 text-ink-3" />
                            {line}
                        </li>
                    ))}
                </ul>
            </div>
            {/* Figma B9.7 order: the warning box sits above the password field. */}
            <div className="flex items-start gap-2.5 rounded-panel border border-warn bg-warn-soft p-3 text-body-sm text-ink">
                <TriangleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-warn-icon" />
                <p className="m-0 min-w-0">{p.closeWarning}</p>
            </div>
            {usesPassword ? (
                <ConfirmPassword
                    value={value}
                    onChange={(next) => {
                        setValue(next);
                        setError(null);
                    }}
                    error={error}
                />
            ) : null}
        </ConfirmDialog>
    );
}

function CloseCard({ profile }) {
    const { markClosed } = useProfile();
    const [open, setOpen] = useState(false);
    return (
        <Card title={p.closeTitle} titleId="close-title">
            <Row
                title={p.closeRow}
                hint={p.closeHint}
                action={
                    <Button variant="danger" onClick={() => setOpen(true)}>
                        {p.closeButton}
                    </Button>
                }
            />
            <CloseAccountDialog open={open} profile={profile} onCancel={() => setOpen(false)} onClosed={markClosed} />
        </Card>
    );
}

/** B9.6 ข้อมูลของฉัน: download my data, close the account. */
export default function DataSection() {
    return (
        <SectionState>
            {(profile) => (
                <>
                    <ExportCard />
                    <CloseCard profile={profile} />
                </>
            )}
        </SectionState>
    );
}
