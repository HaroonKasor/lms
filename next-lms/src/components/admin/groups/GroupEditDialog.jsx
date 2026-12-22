'use client';

import { useId, useRef, useState } from 'react';
import { Button, Field, Input, Modal, Textarea, useToast } from '@/components/ui';
import { updateGroup } from './api';
import { nameTaken, validateGroup } from './rows';
import { g } from './strings';

/** G2 / G2b (Figma 307:17832, 307:18000): two fields, so a dialog (ui rules §1). */
export default function GroupEditDialog({ group, groups, onClose, onSaved, check }) {
    return group ? <EditBody group={group} groups={groups} onClose={onClose} onSaved={onSaved} check={check} /> : null;
}

function EditBody({ group, groups, onClose, onSaved, check }) {
    const toast = useToast();
    const formId = useId();
    const [values, setValues] = useState({ name: group.name || '', description: group.description || '' });
    const [errors, setErrors] = useState({});
    const [formError, setFormError] = useState('');
    const [pending, setPending] = useState(false);
    const lock = useRef(false);

    const set = (key) => (event) => {
        setValues((prev) => ({ ...prev, [key]: event.target.value }));
        if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
    };

    const submit = async (event) => {
        event.preventDefault();
        if (lock.current) return;
        const next = validateGroup(values);
        if (!next.name && nameTaken(groups, group.id, values.name)) next.name = g.nameTaken;
        setErrors(next);
        setFormError('');
        if (Object.keys(next).length) return;
        lock.current = true;
        setPending(true);
        try {
            const result = await updateGroup(group.id, { name: values.name.trim(), description: values.description.trim() });
            if (check?.(result)) {
                onClose();
                return;
            }
            if (!result.ok) {
                setFormError(result.error?.message || g.saveFailed);
                return;
            }
            toast.success(g.saved);
            onSaved?.(result.data?.group || null);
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
            title={g.editTitle}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose} disabled={pending}>
                        {g.cancel}
                    </Button>
                    <Button type="submit" form={formId} loading={pending}>
                        {g.save}
                    </Button>
                </>
            }
        >
            <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-4">
                <Field label={g.name} required error={errors.name}>
                    <Input value={values.name} maxLength={120} onChange={set('name')} disabled={pending} autoComplete="off" />
                </Field>
                <Field label={g.description} required error={errors.description}>
                    <Textarea rows={3} value={values.description} maxLength={500} onChange={set('description')} disabled={pending} />
                </Field>
                {formError ? (
                    <p role="alert" className="m-0 rounded-tag border border-danger-line bg-danger-soft p-3 text-body-sm text-danger-ink">
                        {formError}
                    </p>
                ) : null}
            </form>
        </Modal>
    );
}
