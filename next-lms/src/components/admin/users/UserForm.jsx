'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { KeyRound, Mail } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, Button, ErrorState, Field, Input, Select, Skeleton, buttonClasses, useToast } from '@/components/ui';
import UnsavedChangesGuard from '@/components/admin/common/UnsavedChangesGuard';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { ROUTES, createUser, updateUser } from './api';
import { ResetLinkDialog, SetPasswordDialog } from './PasswordActions';
import { EMPTY_FORM, ROLES, ROLE_CODE, displayName, errorText, fieldErrorFrom, formFromUser, formPayload, statusOf, validateForm } from './rows';
import { u } from './strings';
import useUserRecord from './useUserRecord';

const FIELD_ORDER = ['username', 'email', 'fullName', 'phone', 'password', 'confirmPassword'];

function Section({ title, children }) {
    return (
        <fieldset className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
            <legend className="mb-4 p-0 text-body-lg font-semibold text-ink">{title}</legend>
            <div className="grid grid-cols-1 gap-x-4 gap-y-4 md:grid-cols-2">{children}</div>
        </fieldset>
    );
}

/** Group follows the role on the server (one default group per role), so it is shown, not chosen. */
function groupFor(groups, role) {
    return groups.find((group) => String(group.roleCode || '').toUpperCase() === ROLE_CODE[role]) || null;
}

/**
 * U2 add user (Figma 300:14196), U2b field errors (300:14544), U3b edit with
 * the password actions (300:14858). Full page, two columns, footer at the end
 * of the card; leaving with edits asks first.
 */
export default function UserForm({ user: viewer, mode, userId }) {
    const session = useSessionGuard();
    const record = useUserRecord(mode === 'edit' ? userId : null, session.check);
    const title = mode === 'edit' && record.user ? u.editTitle(displayName(record.user)) : u.createTitle;

    let body;
    if (mode === 'create') body = <FormBody key="create" mode="create" viewer={viewer} groups={record.groups} check={session.check} />;
    else if (record.status === 'loading') body = <FormSkeleton />;
    else if (record.status === 'error') {
        body = (
            <div className="rounded-card border border-line bg-surface">
                <ErrorState title={u.loadUserError} message={record.error} onRetry={record.reload} retryLabel={u.retry} />
            </div>
        );
    } else if (record.status === 'notFound') body = <Locked text={u.notFound} />;
    else if (record.status === 'trashed') body = <Locked text={u.trashedLocked} href={ROUTES.trash} />;
    else if (statusOf(record.user) === 'closed') body = <Locked text={u.closedLocked} href={ROUTES.detail(record.user.id)} />;
    else body = <FormBody key={`edit-${record.user.id}`} mode="edit" viewer={viewer} original={record.user} groups={record.groups} check={session.check} />;

    return (
        <AdminShell
            user={viewer}
            activeHref={ROUTES.list}
            breadcrumb={<Breadcrumb items={[{ label: u.back, href: mode === 'edit' && record.user ? ROUTES.detail(record.user.id) : ROUTES.list }]} />}
            title={title}
        >
            {body}
            {session.dialog}
        </AdminShell>
    );
}

function Locked({ text, href }) {
    return (
        <div className="flex flex-col items-start gap-4 rounded-card border border-line bg-surface p-6 shadow-elev-xs">
            <p className="m-0 text-body text-ink">{text}</p>
            <Link href={href || ROUTES.list} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                {u.back}
            </Link>
        </div>
    );
}

function FormSkeleton() {
    return (
        <div aria-busy="true" className="flex flex-col gap-6 rounded-card border border-line bg-surface p-6 shadow-elev-xs">
            {[0, 1, 2].map((section) => (
                <div key={section} className="flex flex-col gap-4">
                    <Skeleton width={140} height={20} />
                    <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
                        <Skeleton height={64} />
                        <Skeleton height={64} />
                    </div>
                </div>
            ))}
        </div>
    );
}

function FormBody({ mode, viewer, original = null, groups, check }) {
    const router = useRouter();
    const toast = useToast();
    const initial = useMemo(() => (original ? formFromUser(original) : EMPTY_FORM), [original]);
    const [values, setValues] = useState(initial);
    const [errors, setErrors] = useState({});
    const [formError, setFormError] = useState('');
    const [pending, setPending] = useState(false);
    const [saved, setSaved] = useState(false);
    const [passwordDialog, setPasswordDialog] = useState(null); // 'set' | 'reset' | null
    const lock = useRef(false);
    const formRef = useRef(null);
    const self = mode === 'edit' && Number(original?.id) === Number(viewer?.id);
    const dirty = !saved && FIELD_ORDER.concat(['role', 'status']).some((key) => values[key] !== initial[key]);
    const group = groupFor(groups, values.role);

    const set = (key) => (event) => {
        const value = typeof event === 'string' ? event : event.target.value;
        setValues((prev) => ({ ...prev, [key]: value }));
        if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
    };

    const focusFirst = (next) => {
        const key = FIELD_ORDER.find((name) => next[name]);
        if (key) formRef.current?.querySelector(`[name="${key}"]`)?.focus();
    };

    const submit = async (event) => {
        event.preventDefault();
        if (lock.current) return;
        const next = validateForm(values, { mode });
        setErrors(next);
        setFormError('');
        if (Object.keys(next).length) {
            focusFirst(next);
            return;
        }
        lock.current = true;
        setPending(true);
        try {
            const body = formPayload(values, { mode, groups: group ? [group.code] : [], original });
            const result = mode === 'create' ? await createUser(body) : await updateUser(original.id, body);
            if (check(result)) return;
            if (!result.ok) {
                const field = fieldErrorFrom(result);
                if (field) {
                    setErrors({ [field.field]: field.message });
                    focusFirst({ [field.field]: true });
                } else setFormError(errorText(result));
                return;
            }
            setSaved(true);
            toast.success(mode === 'create' ? u.created : u.saved);
            const id = mode === 'create' ? result.data?.user?.id : original.id;
            router.push(id ? ROUTES.detail(id) : ROUTES.list);
        } finally {
            lock.current = false;
            setPending(false);
        }
    };

    const roleOptions = ROLES.map((value) => ({ value, label: u.role[value] }));
    const statusOptions = [
        { value: 'active', label: u.status.active },
        { value: 'suspended', label: u.status.suspended },
        ...(initial.status === 'pending' ? [{ value: 'pending', label: u.status.pending }] : []),
    ];

    // Dialogs (their own forms) sit outside this form: React events from a
    // portal still bubble to React ancestors, so a nested submit would save.
    return (
        <>
            <UnsavedChangesGuard when={dirty} />
            <form ref={formRef} onSubmit={submit} noValidate className="flex flex-col gap-8 rounded-card border border-line bg-surface p-6 shadow-elev-xs max-sm:p-4">

                <Section title={u.sectionAccount}>
                    <Field label={u.username} required error={errors.username}>
                        <Input name="username" autoComplete="off" spellCheck={false} maxLength={50} value={values.username} onChange={set('username')} disabled={pending} />
                    </Field>
                    <Field label={u.email} required error={errors.email}>
                        <Input name="email" type="email" autoComplete="off" maxLength={254} value={values.email} onChange={set('email')} disabled={pending} />
                    </Field>
                    <Field label={u.fullName} required error={errors.fullName}>
                        <Input name="fullName" autoComplete="off" maxLength={200} value={values.fullName} onChange={set('fullName')} disabled={pending} />
                    </Field>
                    <Field label={u.phone} error={errors.phone}>
                        <Input name="phone" type="tel" inputMode="tel" autoComplete="off" maxLength={24} value={values.phone} onChange={set('phone')} disabled={pending} />
                    </Field>
                </Section>

                <Section title={u.sectionAccess}>
                    <Field label={u.roleLabel} required>
                        <Select name="role" options={roleOptions} value={values.role} onChange={set('role')} disabled={pending || self} />
                    </Field>
                    <Field label={u.groupLabel}>
                        <Select options={group ? [{ value: group.code, label: group.name }] : []} value={group?.code ?? null} disabled placeholder={u.never} />
                    </Field>
                    <Field label={u.statusLabel} required>
                        <Select name="status" options={statusOptions} value={values.status} onChange={set('status')} disabled={pending || self} />
                    </Field>
                </Section>

                {mode === 'create' ? (
                    <Section title={u.sectionPassword}>
                        <Field label={u.password} required error={errors.password}>
                            <Input name="password" type="password" autoComplete="new-password" maxLength={72} value={values.password} onChange={set('password')} disabled={pending} />
                        </Field>
                        <Field label={u.confirmPassword} required error={errors.confirmPassword}>
                            <Input name="confirmPassword" type="password" autoComplete="new-password" maxLength={72} value={values.confirmPassword} onChange={set('confirmPassword')} disabled={pending} />
                        </Field>
                    </Section>
                ) : (
                    <fieldset className="m-0 flex min-w-0 flex-col gap-4 border-0 p-0">
                        <legend className="mb-4 p-0 text-body-lg font-semibold text-ink">{u.sectionPasswordEdit}</legend>
                        <div className="flex flex-wrap gap-2">
                            <Button variant="secondary" size="sm" leadingIcon={KeyRound} onClick={() => setPasswordDialog('set')} disabled={pending}>
                                {u.setPassword}
                            </Button>
                            <Button variant="secondary" size="sm" leadingIcon={Mail} onClick={() => setPasswordDialog('reset')} disabled={pending}>
                                {u.sendResetLink}
                            </Button>
                        </div>
                    </fieldset>
                )}

                {formError ? (
                    <p role="alert" className="m-0 rounded-tag border border-danger-line bg-danger-soft p-3 text-body-sm text-danger-ink">
                        {formError}
                    </p>
                ) : null}

                <div className="-mx-6 -mb-6 flex items-center justify-end gap-2 border-t border-line-subtle px-6 py-4 max-sm:-mx-4 max-sm:-mb-4 max-sm:px-4 max-sm:[&>*]:flex-1">
                    <Link href={mode === 'edit' ? ROUTES.detail(original.id) : ROUTES.list} className={buttonClasses({ variant: 'secondary' })}>
                        {u.cancel}
                    </Link>
                    <Button type="submit" loading={pending}>
                        {mode === 'create' ? u.saveCreate : u.saveEdit}
                    </Button>
                </div>
            </form>

            {mode === 'edit' ? (
                <>
                    <SetPasswordDialog open={passwordDialog === 'set'} user={original} onClose={() => setPasswordDialog(null)} check={check} />
                    <ResetLinkDialog open={passwordDialog === 'reset'} user={original} onClose={() => setPasswordDialog(null)} check={check} />
                </>
            ) : null}
        </>
    );
}
