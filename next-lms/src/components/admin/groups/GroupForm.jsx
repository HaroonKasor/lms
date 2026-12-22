'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Eye, Lock, RotateCcw, TriangleAlert, Users, X } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Badge, Breadcrumb, Button, ConfirmDialog, ErrorState, Field, Input, Skeleton, Switch, Textarea, buttonClasses, useToast } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import UnsavedChangesGuard from '@/components/admin/common/UnsavedChangesGuard';
import { PREVIEW_ENABLED, ROUTES, createGroup, getCatalogue, getGroup, getGroupPermissions, saveGroupPermissions, startPreview, updateGroup } from './api';
import { validateGroup } from './rows';
import { g } from './strings';
import PermissionMatrix from './permissions/PermissionMatrix';
import { READ_ONLY_MODULES, completeDraft, diffDrafts, grantedCount, lockedDraft, normaliseCatalogue, rebase, savePayload, signOutCount } from './permissions/matrix';
import { levelLabel, moduleLabel, p } from './permissions/strings';

const CODE_RE = /^[A-Za-z0-9_-]{1,50}$/;
const MAX_FACTS = 6;
const EMPTY = { name: '', code: '', description: '', isActive: true };

const valuesOf = (group) => ({
    name: group?.name || '',
    code: String(group?.code || '').toLowerCase(),
    description: group?.description || '',
    isActive: group?.isActive !== false,
});

/** Field validation for the group card (name / description from rows.js, plus the code). */
export function validateGroupForm(values, { system = false } = {}) {
    const errors = validateGroup(values);
    if (!system) {
        const code = values.code.trim();
        if (!code) errors.code = g.codeRequired;
        else if (!CODE_RE.test(code)) errors.code = g.codeInvalid;
    }
    return errors;
}

/** Labels of the group fields that differ from the saved state (save bar). */
export function changedFields(initial, values) {
    const out = [];
    if (initial.name.trim() !== values.name.trim()) out.push(g.name);
    if (initial.code.trim().toLowerCase() !== values.code.trim().toLowerCase()) out.push(g.code);
    if (initial.description.trim() !== values.description.trim()) out.push(g.description);
    if (initial.isActive !== values.isActive) out.push(g.status);
    return out;
}

/** The save-bar status line ("แก้ไขแล้ว 1 โมดูล", "แก้ไขแล้ว: ชื่อกลุ่ม"). */
export function dirtyText(fields, moduleCount) {
    if (fields.length && moduleCount) return p.dirtyBoth(fields.join(', '), moduleCount);
    if (fields.length) return p.dirtyFields(fields.join(', '));
    if (moduleCount) return p.dirtyModules(moduleCount);
    return '';
}

/**
 * Group form, create and edit (Figma R2.1–R2.7). A full page (ui rules §1):
 * the group card, the permission matrix card (main admin only; anyone else
 * gets 403 ADMIN_ONLY and sees the group without it, R2.6) and a sticky
 * save bar. The catalogue loads separately with its own error and retry
 * (R2.2): group edits are kept and can still be saved.
 */
export default function GroupForm({ user, mode = 'edit', groupId = null }) {
    const router = useRouter();
    const toast = useToast();
    const session = useSessionGuard();
    const { check } = session;
    const isCreate = mode === 'create';

    const [meta, setMeta] = useState({ status: isCreate ? 'ready' : 'loading', group: null, error: null });
    const [initial, setInitial] = useState(EMPTY);
    const [values, setValues] = useState(EMPTY);
    const [errors, setErrors] = useState({});
    const [formError, setFormError] = useState('');
    const [perms, setPerms] = useState({ status: 'loading' });
    const [confirm, setConfirm] = useState(null);
    const [stale, setStale] = useState(false);
    const [saving, setSaving] = useState(false);
    const lock = useRef(false);
    const seq = useRef(0);

    const fetchMeta = useCallback(() => {
        if (isCreate) return Promise.resolve();
        return getGroup(groupId).then((result) => {
            if (check(result)) return;
            if (result.ok && result.data?.group) {
                const next = valuesOf(result.data.group);
                setMeta({ status: 'ready', group: result.data.group, error: null });
                setInitial(next);
                setValues(next);
            } else if (result.status === 404) setMeta({ status: 'missing', group: null, error: null });
            else setMeta({ status: 'error', group: null, error: result.error?.message || null });
        });
    }, [check, groupId, isCreate]);

    const loadMeta = useCallback(() => {
        setMeta((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchMeta();
    }, [fetchMeta]);

    const fetchPerms = useCallback(() => {
        seq.current += 1;
        const mine = seq.current;
        return Promise.all([getCatalogue(), isCreate ? Promise.resolve(null) : getGroupPermissions(groupId)]).then(([catalogue, grants]) => {
            if (mine !== seq.current) return;
            if (check(catalogue) || (grants && check(grants))) return;
            if (catalogue.status === 403 || grants?.status === 403) {
                setPerms({ status: 'forbidden' });
                return;
            }
            if (!catalogue.ok || (grants && !grants.ok)) {
                setPerms({ status: 'error', message: (grants && !grants.ok ? grants : catalogue).error?.message || null });
                return;
            }
            const modules = normaliseCatalogue(catalogue.data);
            const data = grants?.data || { version: 0, permissions: {}, unknownGrants: {}, memberCount: 0, group: { system: false, locked: false, wideImpact: false, active: true } };
            const locked = Boolean(data.group?.locked);
            const base = locked ? lockedDraft(modules) : completeDraft(modules, data.permissions);
            setPerms({
                status: 'ready',
                modules,
                base,
                draft: base,
                version: Number(data.version) || 0,
                unknownGrants: data.unknownGrants && typeof data.unknownGrants === 'object' ? data.unknownGrants : {},
                memberCount: Number(data.memberCount) || 0,
                carries: Boolean(data.carriesPermissions),
                group: data.group || {},
            });
            setStale(false);
        });
    }, [check, groupId, isCreate]);

    const loadPerms = useCallback(() => {
        setPerms((prev) => ({ ...prev, status: 'loading' }));
        fetchPerms();
    }, [fetchPerms]);

    useEffect(() => {
        fetchMeta();
        fetchPerms();
    }, [fetchMeta, fetchPerms]);

    const ready = perms.status === 'ready';
    const locked = ready && Boolean(perms.group?.locked);
    const system = Boolean(meta.group?.isSystemDefault);
    const changes = useMemo(() => (ready && !locked ? diffDrafts(perms.modules, perms.base, perms.draft) : []), [ready, locked, perms]);
    const fields = changedFields(initial, values);
    const dirty = fields.length > 0 || changes.length > 0;
    const memberCount = ready ? perms.memberCount : Number(meta.group?.memberCount) || 0;

    const set = (key) => (event) => {
        const value = event?.target ? event.target.value : event;
        setValues((prev) => ({ ...prev, [key]: value }));
        if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
    };

    const setDraft = (draft) => setPerms((prev) => (prev.status === 'ready' ? { ...prev, draft } : prev));

    // ── Save ────────────────────────────────────────────────────────────
    const submit = (event) => {
        event?.preventDefault();
        if (lock.current) return;
        const next = validateGroupForm(values, { system });
        setErrors(next);
        setFormError('');
        if (Object.keys(next).length) return;
        if (!dirty) return;
        const deactivating = !isCreate && initial.isActive && !values.isActive;
        const signOut = isCreate ? 0 : signOutCount({ changes, memberCount, active: initial.isActive, deactivating, carries: ready && grantedCount(perms.modules, perms.base) > 0 });
        const wide = ready && Boolean(perms.group?.wideImpact) && changes.length > 0;
        if (wide) setConfirm({ kind: 'system', signOut });
        else if (signOut > 0) setConfirm({ kind: 'lower', signOut, deactivating });
        else run();
    };

    async function run() {
        if (lock.current) return;
        lock.current = true;
        setSaving(true);
        try {
            if (isCreate) await runCreate();
            else await runEdit();
        } finally {
            lock.current = false;
            setSaving(false);
            setConfirm(null);
        }
    }

    const groupBody = () => ({
        name: values.name.trim(),
        description: values.description.trim(),
        isActive: values.isActive,
        ...(system ? {} : { code: values.code.trim() }),
    });

    async function runCreate() {
        const result = await createGroup(groupBody());
        if (check(result)) return;
        if (!result.ok || !result.data?.group?.id) {
            if (result.error?.field === 'code' || result.error?.code === 'GROUP_CODE_EXISTS') setErrors((prev) => ({ ...prev, code: result.error.message }));
            else setFormError(result.error?.message || g.saveFailed);
            return;
        }
        const newId = result.data.group.id;
        if (changes.length) {
            const saved = await saveGroupPermissions(newId, savePayload(perms.modules, perms.draft, {}, 0));
            if (check(saved)) return;
            if (!saved.ok) toast.error(`${p.permissionsFailed}: ${saved.error?.message || ''}`.trim());
        }
        setInitial(values);
        setPerms((prev) => (prev.status === 'ready' ? { ...prev, base: prev.draft } : prev));
        toast.success(g.created);
        router.replace(ROUTES.edit(newId));
    }

    async function runEdit() {
        if (fields.length) {
            const result = await updateGroup(groupId, groupBody());
            if (check(result)) return;
            if (!result.ok) {
                if (result.error?.code === 'GROUP_CODE_EXISTS' || result.error?.field === 'code') setErrors((prev) => ({ ...prev, code: result.error.message }));
                else setFormError(result.error?.message || g.saveFailed);
                return;
            }
            const saved = result.data?.group ? valuesOf(result.data.group) : values;
            setInitial(saved);
            setValues(saved);
            if (result.data?.group) setMeta((prev) => ({ ...prev, group: { ...prev.group, ...result.data.group } }));
        }
        let revoked = 0;
        if (changes.length) {
            const result = await saveGroupPermissions(groupId, savePayload(perms.modules, perms.draft, perms.unknownGrants, perms.version));
            if (check(result)) return;
            if (!result.ok) {
                const code = result.error?.code;
                const body = result.data?.error || {};
                if (code === 'STALE_VERSION') {
                    // R2.7: take the server's state as the new base, keep this person's edits on top.
                    setPerms((prev) => {
                        if (prev.status !== 'ready') return prev;
                        const next = rebase(prev.modules, { base: prev.base, draft: prev.draft, server: body.permissions || {} });
                        return { ...prev, ...next, version: Number(body.version) || 0 };
                    });
                    setStale(true);
                    return;
                }
                if (result.status === 403) {
                    setPerms({ status: 'forbidden' });
                    toast.error(result.error?.message || p.adminOnly);
                    return;
                }
                toast.error(code === 'GROUP_PERMISSIONS_LOCKED' ? p.lockedError : result.error?.message || p.permissionsFailed);
                return;
            }
            const data = result.data || {};
            setPerms((prev) => {
                if (prev.status !== 'ready') return prev;
                const base = completeDraft(prev.modules, data.permissions || prev.draft);
                return {
                    ...prev,
                    base,
                    draft: base,
                    version: Number(data.version) || prev.version + 1,
                    unknownGrants: data.unknownGrants && typeof data.unknownGrants === 'object' ? data.unknownGrants : prev.unknownGrants,
                    memberCount: Number(data.memberCount ?? prev.memberCount) || 0,
                    carries: Boolean(data.carriesPermissions),
                };
            });
            setStale(false);
            if (data.sessionsRevoked) revoked = Number(data.memberCount) || 0;
        }
        toast.success(revoked > 0 ? p.savedSignedOut(revoked) : p.saved);
    }

    const reloadLatest = () => {
        setStale(false);
        loadPerms();
    };

    const preview = async () => {
        const result = await startPreview(groupId);
        if (check(result)) return;
        if (!result.ok) {
            toast.error(result.error?.message || p.previewFailed);
            return;
        }
        router.push('/admin-dashboard');
    };

    // ── Render ──────────────────────────────────────────────────────────
    const breadcrumb = <Breadcrumb items={[{ label: g.back, href: ROUTES.list }]} />;

    if (meta.status !== 'ready') {
        let body;
        if (meta.status === 'loading') body = <FormSkeleton />;
        else if (meta.status === 'error') {
            body = (
                <div className="rounded-card border border-line bg-surface">
                    <ErrorState title={g.loadGroupError} message={meta.error} onRetry={loadMeta} retryLabel={g.retry} />
                </div>
            );
        } else {
            body = (
                <div className="flex flex-col items-start gap-4 rounded-card border border-line bg-surface p-6 shadow-elev-xs">
                    <p className="m-0 text-body text-ink">{g.notFound}</p>
                    <Link href={ROUTES.list} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                        {g.back}
                    </Link>
                </div>
            );
        }
        return (
            <AdminShell user={user} activeHref={ROUTES.list} breadcrumb={breadcrumb} title={g.pageTitle}>
                {body}
                {session.dialog}
            </AdminShell>
        );
    }

    const title = isCreate ? (
        g.createTitle
    ) : (
        <span className="inline-flex min-w-0 flex-wrap items-center gap-2">
            <span className="min-w-0 break-words">{meta.group.name}</span>
            {system ? (
                <Badge icon={Lock} className="align-middle">
                    {p.badgeSystem}
                </Badge>
            ) : null}
        </span>
    );

    const actions =
        PREVIEW_ENABLED && !isCreate && ready && !locked ? (
            <Button variant="secondary" leadingIcon={Eye} onClick={preview} className="max-sm:w-full">
                {p.preview}
            </Button>
        ) : null;

    const total = ready ? perms.modules.length : 0;
    const granted = ready ? grantedCount(perms.modules, perms.draft) : 0;

    return (
        <AdminShell user={user} activeHref={ROUTES.list} breadcrumb={breadcrumb} title={title} actions={actions}>
            <UnsavedChangesGuard when={dirty && !saving} />
            <form onSubmit={submit} noValidate className="flex flex-col gap-5">
                <section className="rounded-card border border-line bg-surface shadow-elev-xs" aria-labelledby="group-info-title">
                    <div className="flex min-h-[3.75rem] items-center border-b border-line-subtle px-6 py-4 max-sm:px-4">
                        <h2 id="group-info-title" className="m-0 text-body-lg font-medium text-ink">
                            {g.infoTitle}
                        </h2>
                    </div>
                    <div className="grid grid-cols-1 gap-5 p-6 max-sm:p-4 md:grid-cols-2">
                        <Field label={g.name} required error={errors.name}>
                            <Input value={values.name} maxLength={120} onChange={set('name')} disabled={saving} autoComplete="off" />
                        </Field>
                        <Field label={g.code} required error={errors.code} disabled={system}>
                            <Input value={values.code} maxLength={50} onChange={set('code')} disabled={saving || system} autoComplete="off" spellCheck={false} />
                        </Field>
                        <Field label={g.description} required error={errors.description}>
                            <Textarea rows={3} value={values.description} maxLength={500} onChange={set('description')} disabled={saving} />
                        </Field>
                        <div className="flex flex-col gap-5">
                            <div className="flex flex-col gap-1.5">
                                <span className="text-body-sm font-medium text-ink">{g.status}</span>
                                <div className="flex min-h-10 items-center">
                                    <Switch
                                        checked={values.isActive}
                                        onCheckedChange={(checked) => set('isActive')(Boolean(checked))}
                                        label={values.isActive ? g.statusActive : g.statusInactive}
                                        disabled={saving || system}
                                    />
                                </div>
                            </div>
                            {isCreate ? null : (
                                <div className="flex flex-col gap-1.5">
                                    <span className="text-body-sm font-medium text-ink">{g.members}</span>
                                    <div className="flex min-h-10 flex-wrap items-center gap-3">
                                        <span className="text-body text-ink tabular-nums">{g.people(memberCount)}</span>
                                        <Link href={ROUTES.detail(groupId)} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                                            <Users aria-hidden="true" size={16} />
                                            {g.viewMembers}
                                        </Link>
                                        {perms.status === 'forbidden' ? (
                                            <>
                                                <Button variant="secondary" size="sm" leadingIcon={Lock} disabled aria-describedby="group-admin-only">
                                                    {g.addMembers}
                                                </Button>
                                                <span id="group-admin-only" className="text-caption text-ink-3">
                                                    {p.adminOnly}
                                                </span>
                                            </>
                                        ) : null}
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                    {formError ? (
                        <p role="alert" className="mx-6 mb-6 mt-0 rounded-tag border border-danger-line bg-danger-soft p-3 text-body-sm text-danger-ink max-sm:mx-4 max-sm:mb-4">
                            {formError}
                        </p>
                    ) : null}
                </section>

                {perms.status === 'forbidden' ? null : (
                    <section className="rounded-card border border-line bg-surface shadow-elev-xs" aria-labelledby="group-perm-title">
                        <div className="flex min-h-[3.75rem] flex-wrap items-center gap-x-3 gap-y-1 border-b border-line-subtle px-6 py-4 max-sm:px-4">
                            <h2 id="group-perm-title" className="m-0 min-w-0 flex-1 text-body-lg font-medium text-ink">
                                {p.cardTitle}
                            </h2>
                            {locked ? (
                                <span className="inline-flex flex-wrap items-center gap-3">
                                    <Badge icon={Lock}>{p.locked}</Badge>
                                    <span className="text-body-sm text-ink-2">{p.lockedReason}</span>
                                </span>
                            ) : ready ? (
                                <span className="text-body-sm text-ink-2 tabular-nums" aria-live="polite">
                                    <span className="max-sm:hidden">{p.granted(granted, total)}</span>
                                    <span className="sm:hidden">{p.count(granted, total)}</span>
                                </span>
                            ) : null}
                        </div>
                        <div className="p-6 max-sm:p-4">
                            {perms.status === 'loading' ? (
                                <div aria-busy="true" className="flex flex-col gap-3">
                                    {[0, 1, 2].map((i) => (
                                        <Skeleton key={i} height={46} className="rounded-panel" />
                                    ))}
                                </div>
                            ) : perms.status === 'error' ? (
                                <ErrorState title={p.catalogueError} message={perms.message} onRetry={loadPerms} retryLabel={p.retry} />
                            ) : (
                                <PermissionMatrix
                                    key={`${perms.version}-${locked}`}
                                    modules={perms.modules}
                                    base={perms.base}
                                    draft={perms.draft}
                                    onChange={setDraft}
                                    locked={locked}
                                    readOnly={saving}
                                    unknownGrants={perms.unknownGrants}
                                />
                            )}
                        </div>
                    </section>
                )}

                <div className="sticky bottom-4 z-10 flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface px-6 py-4 shadow-elev-sm max-sm:px-4">
                    <Link href={ROUTES.list} className={buttonClasses({ variant: 'ghost' })}>
                        {g.cancel}
                    </Link>
                    <span className="min-w-0 flex-1 text-body-sm text-ink-2" aria-live="polite">
                        {dirtyText(fields, changes.length)}
                    </span>
                    <Button type="submit" loading={saving} disabled={!dirty}>
                        {g.save}
                    </Button>
                </div>
            </form>

            {stale ? <StaleNotice onReload={reloadLatest} onDismiss={() => setStale(false)} /> : null}

            <SaveConfirm
                confirm={confirm}
                name={values.name.trim() || meta.group?.name || ''}
                roleCode={String(meta.group?.roleCode || '').toUpperCase()}
                changes={changes}
                memberCount={memberCount}
                onCancel={() => setConfirm(null)}
                onConfirm={run}
            />
            {session.dialog}
        </AdminShell>
    );
}

/** R2.3 (lowering) and R2.4 (system group) confirmations; one dialog when both apply (Figma notes 5). */
function SaveConfirm({ confirm, name, roleCode, changes, memberCount, onCancel, onConfirm }) {
    if (!confirm) return null;
    const shown = changes.slice(0, MAX_FACTS).map((change) => ({
        label: moduleLabel(change.key),
        value: p.change(levelLabel(change.key, change.from, READ_ONLY_MODULES), levelLabel(change.key, change.to, READ_ONLY_MODULES)),
    }));
    if (changes.length > MAX_FACTS) shown.push({ label: '…', value: p.moreChanges(changes.length - MAX_FACTS) });

    if (confirm.kind === 'system') {
        const details = [...shown, { label: p.membersNow, value: p.people(memberCount) }];
        if (p.newMembersAuto[roleCode]) details.push({ label: p.newMembers, value: p.newMembersAuto[roleCode] });
        const warning = confirm.signOut > 0 ? `${p.systemWarning(memberCount)} ${p.lowerWarning(confirm.signOut)}` : p.systemWarning(memberCount);
        return (
            <ConfirmDialog
                open
                size="md"
                icon={Users}
                title={p.systemTitle(name)}
                details={details}
                warning={warning}
                confirmLabel={p.systemConfirm}
                onCancel={onCancel}
                onConfirm={onConfirm}
            />
        );
    }

    const lowered = changes.filter((change) => change.lowered);
    const details = [...shown];
    if (confirm.deactivating) details.unshift({ label: p.statusRow, value: p.statusChange });
    details.push({ label: p.affected, value: p.people(confirm.signOut) });
    return (
        <ConfirmDialog
            open
            size="md"
            icon={TriangleAlert}
            title={p.lowerTitle(name)}
            details={details}
            warning={p.lowerWarning(confirm.signOut)}
            confirmLabel={lowered.length ? p.lowerConfirm(lowered.length) : p.deactivateConfirm}
            onCancel={onCancel}
            onConfirm={onConfirm}
        />
    );
}

/** R2.7: someone else saved first. The edits stay; "โหลดล่าสุด" drops them. */
function StaleNotice({ onReload, onDismiss }) {
    return (
        <div role="alert" className="fixed left-4 right-4 top-20 z-40 flex items-center gap-3 rounded-card border border-line bg-surface py-3 pl-4 pr-3 shadow-elev-lg sm:left-auto sm:right-6 sm:max-w-[30rem]">
            <TriangleAlert aria-hidden="true" size={20} className="shrink-0 text-warn-icon" />
            <p className="m-0 min-w-0 flex-1 text-body text-ink">{p.stale}</p>
            <Button variant="secondary" size="sm" leadingIcon={RotateCcw} onClick={onReload}>
                {p.reloadLatest}
            </Button>
            <Button variant="ghost" size="sm" icon={X} aria-label={p.dismiss} onClick={onDismiss} />
        </div>
    );
}

function FormSkeleton() {
    return (
        <div aria-busy="true" className="flex flex-col gap-5">
            <Skeleton height={300} className="rounded-card" />
            <Skeleton height={420} className="rounded-card" />
        </div>
    );
}
