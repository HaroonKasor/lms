'use client';

import { useId, useRef, useState } from 'react';
import { KeyRound, Mail } from 'lucide-react';
import { Button, ConfirmDialog, Field, Input, Modal, useToast } from '@/components/ui';
import { checkPasswordPolicy } from '@/lib/validation/register';
import { sendResetLink, setPassword } from './api';
import { displayName, errorText } from './rows';
import { u } from './strings';

/** "ตั้งรหัสผ่านใหม่" (U3b): new + confirm, PATCH /api/users?id=. */
export function SetPasswordDialog({ open, user, onClose, check }) {
    return open && user ? <SetPasswordBody user={user} onClose={onClose} check={check} /> : null;
}

function SetPasswordBody({ user, onClose, check }) {
    const toast = useToast();
    const formId = useId();
    const [values, setValues] = useState({ password: '', confirm: '' });
    const [errors, setErrors] = useState({});
    const [pending, setPending] = useState(false);
    const lock = useRef(false);

    const submit = async (event) => {
        event.preventDefault();
        if (lock.current) return;
        const next = {};
        const policy = checkPasswordPolicy(values.password, 'password');
        if (policy) next.password = policy.message;
        if (!values.confirm) next.confirm = u.errRequired(u.confirmPassword);
        else if (values.confirm !== values.password) next.confirm = u.errPasswordMatch;
        setErrors(next);
        if (Object.keys(next).length) return;
        lock.current = true;
        setPending(true);
        try {
            const result = await setPassword(user.id, values.password);
            if (check?.(result)) {
                onClose();
                return;
            }
            if (!result.ok) {
                toast.error(errorText(result));
                return;
            }
            toast.success(u.passwordSaved);
            onClose();
        } finally {
            lock.current = false;
            setPending(false);
        }
    };

    return (
        <Modal
            open
            onClose={onClose}
            dismissible={!pending}
            size="md"
            icon={KeyRound}
            title={u.passwordTitle(displayName(user))}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose} disabled={pending}>
                        {u.cancel}
                    </Button>
                    <Button type="submit" form={formId} loading={pending}>
                        {u.passwordConfirmLabel}
                    </Button>
                </>
            }
        >
            <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
                <Field label={u.password} required error={errors.password}>
                    <Input
                        type="password"
                        autoComplete="new-password"
                        maxLength={72}
                        value={values.password}
                        onChange={(event) => setValues((prev) => ({ ...prev, password: event.target.value }))}
                        disabled={pending}
                    />
                </Field>
                <Field label={u.confirmPassword} required error={errors.confirm}>
                    <Input
                        type="password"
                        autoComplete="new-password"
                        maxLength={72}
                        value={values.confirm}
                        onChange={(event) => setValues((prev) => ({ ...prev, confirm: event.target.value }))}
                        disabled={pending}
                    />
                </Field>
            </form>
        </Modal>
    );
}

/** "ส่งลิงก์รีเซ็ตทางอีเมล": the normal forgot-password mail (30-minute link) to the user's e-mail. */
export function ResetLinkDialog({ open, user, onClose, check }) {
    const toast = useToast();
    const send = async () => {
        const result = await sendResetLink(user.email);
        if (check?.(result)) {
            onClose();
            return;
        }
        if (!result.ok) {
            toast.error(errorText(result));
            return;
        }
        toast.success(u.resetSent);
        onClose();
    };
    return (
        <ConfirmDialog
            open={Boolean(open && user)}
            icon={Mail}
            size="md"
            title={u.resetTitle(user ? displayName(user) : '')}
            details={user ? [
                { label: u.resetTo, value: user.email },
                { label: u.resetValid, value: u.resetValidValue },
            ] : []}
            confirmLabel={u.resetSend}
            onCancel={onClose}
            onConfirm={send}
        />
    );
}
