'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Trash2 } from 'lucide-react';
import { Avatar, Button, ConfirmDialog, Dropzone, Field, Input, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/client/apiFetch';
import { Card, useProfile } from './ProfileFrame';
import SectionState from './SectionState';
import { AVATAR_MAX_BYTES, FIELD_LIMITS, avatarErrorText, avatarProblem, displayNameOf, formFrom, profileChanges, validateProfile } from './rules';
import { p } from './strings';

function ProfileForm({ profile }) {
    const { update } = useProfile();
    const router = useRouter();
    const toast = useToast();
    const [form, setForm] = useState(() => formFrom(profile));
    const [serverErrors, setServerErrors] = useState({});
    const [saving, setSaving] = useState(false);
    const [avatar, setAvatar] = useState(profile.avatarUrl || null);
    const [file, setFile] = useState(null);
    const [avatarError, setAvatarError] = useState(null);
    const [uploading, setUploading] = useState(false);
    const [removeOpen, setRemoveOpen] = useState(false);

    // Server errors only win while they are set (typing in a field clears its own).
    const errors = { ...validateProfile(form), ...Object.fromEntries(Object.entries(serverErrors).filter(([, text]) => text)) };
    const changes = profileChanges(form, profile);
    const dirty = Object.keys(changes).length > 0;
    const canSave = dirty && Object.keys(validateProfile(form)).length === 0 && !saving;

    const set = (field) => (event) => {
        const value = event.target.value;
        setForm((prev) => ({ ...prev, [field]: value }));
        setServerErrors((prev) => ({ ...prev, [field]: undefined }));
    };

    const save = async (event) => {
        event.preventDefault();
        if (!canSave) return;
        setSaving(true);
        const result = await apiFetch('/api/me/profile', { method: 'PATCH', body: changes });
        setSaving(false);
        if (!result.ok) {
            const field = result.error?.field;
            if (result.error?.code === 'INVALID_PROFILE' && field && FIELD_LIMITS[field] !== undefined) {
                setServerErrors({ [field]: p.invalidField(p[field] || field) });
            } else {
                toast.error(result.status === 429 ? p.rateLimited : result.error?.message || p.failed);
            }
            return;
        }
        const next = result.data?.profile || { ...profile, ...changes };
        update(next);
        setForm(formFrom(next));
        toast.success(p.saved);
        router.refresh(); // the header shows the new name
    };

    const pickAvatar = async (picked) => {
        setFile(picked);
        setAvatarError(null);
        if (!picked) return;
        const problem = avatarProblem(picked);
        if (problem) {
            setAvatarError(problem);
            return;
        }
        setUploading(true);
        const body = new FormData();
        body.append('file', picked, picked.name);
        const result = await apiFetch('/api/me/avatar', { method: 'POST', body });
        setUploading(false);
        if (!result.ok || !result.data?.avatarUrl) {
            setAvatarError(avatarErrorText(result));
            return;
        }
        setAvatar(result.data.avatarUrl);
        setFile(null);
        update({ ...profile, avatarUrl: result.data.avatarUrl });
        toast.success(p.avatarSaved);
        router.refresh();
    };

    const removeAvatar = async () => {
        const result = await apiFetch('/api/me/avatar', { method: 'DELETE' });
        if (!result.ok) {
            toast.error(result.status === 429 ? p.rateLimited : avatarErrorText(result));
            return;
        }
        setRemoveOpen(false);
        setAvatar(null);
        update({ ...profile, avatarUrl: null });
        toast.success(p.avatarRemoved);
        router.refresh();
    };

    const field = (name, { required = false, placeholder, type = 'text', autoComplete } = {}) => (
        <Field label={p[name]} required={required} error={errors[name]}>
            <Input
                type={type}
                value={form[name]}
                onChange={set(name)}
                maxLength={FIELD_LIMITS[name]}
                placeholder={placeholder}
                autoComplete={autoComplete}
                disabled={saving}
            />
        </Field>
    );

    return (
        <Card title={p.personalTitle} titleId="personal-title">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                <Avatar src={avatar} name={displayNameOf(form, profile.displayName)} size="2xl" className="self-center sm:self-auto" />
                <div className="flex min-w-0 flex-1 flex-col gap-2">
                    <Dropzone
                        label={p.avatarLabel}
                        labelHidden
                        prompt={p.avatarPrompt}
                        tooLargeLabel={p.avatarTooLargeShort}
                        accept="image/jpeg,image/png,image/webp"
                        acceptLabel={p.avatarAccept}
                        maxSize={AVATAR_MAX_BYTES}
                        limitText={p.avatarLimit}
                        file={file}
                        onFileChange={pickAvatar}
                        error={avatarError}
                        disabled={uploading}
                    />
                    {avatar ? (
                        <Button variant="ghost" size="sm" leadingIcon={Trash2} className="self-start" onClick={() => setRemoveOpen(true)} disabled={uploading}>
                            {p.avatarRemove}
                        </Button>
                    ) : null}
                </div>
            </div>
            <form onSubmit={save} noValidate className="flex flex-col gap-5">
                <div className="grid gap-x-4 gap-y-5 sm:grid-cols-2">
                    {field('firstName', { required: true, autoComplete: 'given-name' })}
                    {field('lastName', { required: true, autoComplete: 'family-name' })}
                    {/* Optional: empty shows first + last name (PATCH /api/me/profile { displayName }). */}
                    <Field label={p.displayName} error={errors.displayName}>
                        <Input
                            value={form.displayName}
                            onChange={set('displayName')}
                            maxLength={FIELD_LIMITS.displayName}
                            placeholder={displayNameOf(form)}
                            autoComplete="nickname"
                            disabled={saving}
                        />
                    </Field>
                    {field('phone', { placeholder: p.phonePlaceholder, type: 'tel', autoComplete: 'tel' })}
                    {field('organization', { placeholder: p.organizationPlaceholder, autoComplete: 'organization' })}
                    {field('position', { placeholder: p.positionPlaceholder, autoComplete: 'organization-title' })}
                </div>
                <div className="flex justify-end">
                    <Button type="submit" size="lg" pill disabled={!canSave} loading={saving}>
                        {p.save}
                    </Button>
                </div>
            </form>
            <ConfirmDialog
                open={removeOpen}
                tone="danger"
                icon={Trash2}
                title={p.avatarRemoveTitle}
                warning={p.avatarRemoveWarn}
                confirmLabel={p.avatarRemove}
                cancelLabel={p.cancel}
                onCancel={() => setRemoveOpen(false)}
                onConfirm={removeAvatar}
            />
        </Card>
    );
}

/** B9.1 / B9.2 / B9.3 ข้อมูลส่วนตัว. */
export default function PersonalSection() {
    return <SectionState>{(profile) => <ProfileForm key={profile.email} profile={profile} />}</SectionState>;
}
