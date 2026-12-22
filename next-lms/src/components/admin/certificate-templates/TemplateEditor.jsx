'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { FileText, X } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, Button, Dropzone, ErrorState, Field, Input, Skeleton, Switch, buttonClasses, useToast } from '@/components/ui';
import UnsavedChangesGuard from '@/components/admin/common/UnsavedChangesGuard';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { ROUTES, createTemplate, getTemplate, listTemplates, updateTemplate } from './api';
import CanvasCard from './CertificateCanvas';
import { MAX_IMAGE, blankValues, isBundled, requestBody, templateError, validateTemplate, valuesFrom } from './model';
import PreviewDialog from './PreviewDialog';
import { c } from './strings';

/**
 * L-D2 editor (Figma 267:11581): the certificate canvas with every field as a
 * marker you can drag (or nudge with the arrow keys), the numeric positions
 * per field, and the settings (name, signer, background / signature images,
 * default). PDF preview renders through the API once saved.
 */
export default function TemplateEditor({ user, editId }) {
    const session = useSessionGuard();
    const { check } = session;
    const [load, setLoad] = useState({ status: 'loading', template: null, defaults: null, error: null });
    const seq = useRef(0);

    const fetchAll = useCallback(() => {
        seq.current += 1;
        const mine = seq.current;
        const one = editId ? getTemplate(editId) : Promise.resolve(null);
        return Promise.all([one, listTemplates()]).then(([single, list]) => {
            if (mine !== seq.current) return;
            if (check(single) || check(list)) {
                setLoad({ status: 'error', template: null, defaults: null, error: null });
                return;
            }
            const defaults = (list.ok && Array.isArray(list.data?.items) ? list.data.items : []).find((t) => t.isDefault)?.fields || null;
            if (!editId) {
                setLoad({ status: 'ready', template: null, defaults, error: null });
                return;
            }
            if (single.ok && single.data?.template) setLoad({ status: 'ready', template: single.data.template, defaults, error: null });
            else if (single.status === 404) setLoad({ status: 'notFound', template: null, defaults, error: null });
            else setLoad({ status: 'error', template: null, defaults: null, error: single.error?.message || null });
        });
    }, [editId, check]);

    useEffect(() => {
        fetchAll();
    }, [fetchAll]);

    const breadcrumb = <Breadcrumb items={[{ label: c.back, href: ROUTES.list }]} />;
    if (load.status !== 'ready') {
        let body;
        if (load.status === 'loading') {
            body = (
                <div aria-busy="true" className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
                    <Skeleton height={520} className="rounded-card" />
                    <Skeleton height={520} className="rounded-card" />
                </div>
            );
        } else if (load.status === 'notFound') {
            body = (
                <div className="flex flex-col items-start gap-4 rounded-card border border-line bg-surface p-6 shadow-elev-xs">
                    <p className="m-0 text-body text-ink">{c.notFound}</p>
                    <Link href={ROUTES.list} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                        {c.back}
                    </Link>
                </div>
            );
        } else {
            body = (
                <div className="rounded-card border border-line bg-surface">
                    <ErrorState title={c.loadOneError} message={load.error} onRetry={() => { setLoad((p) => ({ ...p, status: 'loading' })); fetchAll(); }} retryLabel={c.retry} />
                </div>
            );
        }
        return (
            <AdminShell user={user} activeHref={ROUTES.list} breadcrumb={breadcrumb} title={editId ? c.pageTitle : c.newTitle}>
                {body}
                {session.dialog}
            </AdminShell>
        );
    }
    return <Editor key={editId || 'new'} user={user} editId={editId} template={load.template} defaults={load.defaults} check={check} breadcrumb={breadcrumb} sessionDialog={session.dialog} />;
}

function Editor({ user, editId, template, defaults, check, breadcrumb, sessionDialog }) {
    const router = useRouter();
    const toast = useToast();
    const initial = useMemo(() => (template ? valuesFrom(template) : blankValues(defaults)), [template, defaults]);
    const [values, setValues] = useState(initial);
    const [background, setBackground] = useState(null);
    const [signature, setSignature] = useState(null);
    const [errors, setErrors] = useState({});
    const [formError, setFormError] = useState('');
    const [pending, setPending] = useState(false);
    const [saved, setSaved] = useState(false);
    const [sample, setSample] = useState(false);
    const [selected, setSelected] = useState('recipient');
    const [previewing, setPreviewing] = useState(false);
    const lock = useRef(false);
    const rootRef = useRef(null);

    const dirty = !saved && (Boolean(background) || Boolean(signature) || JSON.stringify(values) !== JSON.stringify(initial));
    const errorCount = Object.keys(errors).length;
    const bundledBg = isBundled(values.backgroundUrl) ? values.backgroundUrl : null;
    const privateBg = !background && values.backgroundUrl && !bundledBg;

    const change = (next) => {
        setValues(next);
        if (errorCount) setErrors(validateTemplate(next));
    };
    const setField = (key) => (event) => change({ ...values, [key]: event.target.value });
    const setPos = (name, patch) => change({ ...values, positions: { ...values.positions, [name]: { ...values.positions[name], ...patch } } });

    const save = async () => {
        if (lock.current) return;
        const next = validateTemplate(values);
        setErrors(next);
        setFormError('');
        if (Object.keys(next).length) {
            // A position error may belong to a field that is not selected: select it so its numbers show.
            const field = Object.keys(next).map((key) => key.split('.')).find((parts) => parts.length === 2)?.[0];
            if (field && !Object.keys(next).some((key) => !key.includes('.'))) setSelected(field);
            requestAnimationFrame(() => rootRef.current?.querySelector('[aria-invalid="true"]')?.focus());
            return;
        }
        lock.current = true;
        setPending(true);
        try {
            const body = requestBody(values, { background, signature });
            const result = editId ? await updateTemplate(editId, body) : await createTemplate(body);
            if (check(result)) return;
            if (!result.ok) {
                setFormError(templateError(result));
                return;
            }
            setSaved(true);
            toast.success(editId ? c.saved : c.created);
            const id = result.data?.template?.id;
            router.push(!editId && id ? ROUTES.edit(id) : ROUTES.list);
        } finally {
            lock.current = false;
            setPending(false);
        }
    };

    return (
        <AdminShell
            user={user}
            activeHref={ROUTES.list}
            breadcrumb={breadcrumb}
            title={values.name.trim() || (editId ? c.pageTitle : c.newTitle)}
            actions={
                <>
                    <Link href={ROUTES.list} className={buttonClasses({ variant: 'secondary' })}>
                        {c.cancel}
                    </Link>
                    {editId ? (
                        <Button variant="secondary" leadingIcon={FileText} disabled={dirty} onClick={() => setPreviewing(true)} title={dirty ? c.previewSaveFirst : undefined}>
                            {dirty ? c.previewSaveFirst : c.menuPreview}
                        </Button>
                    ) : null}
                    <Button onClick={save} loading={pending}>
                        {c.save}
                    </Button>
                </>
            }
        >
            <UnsavedChangesGuard when={dirty} />
            {errorCount || formError ? (
                <div role="alert" className="flex items-start gap-2.5 rounded-control border border-danger-line bg-danger-soft p-3 text-body-sm text-danger-ink">
                    <X aria-hidden="true" size={18} className="mt-px shrink-0 text-danger" />
                    <p className="m-0 min-w-0">{formError || c.errSummary(errorCount)}</p>
                </div>
            ) : null}

            <div ref={rootRef} className="grid grid-cols-1 items-start gap-4 xl:grid-cols-[minmax(0,1fr)_360px]">
                <CanvasCard
                    values={values}
                    errors={errors}
                    sample={sample}
                    onSample={setSample}
                    background={background}
                    bundledBackground={bundledBg}
                    privateBackground={Boolean(privateBg)}
                    signatureFile={signature}
                    selected={selected}
                    onSelect={setSelected}
                    onMove={(field, x, y) => setPos(field, { x, y })}
                    onPosition={setPos}
                />

                <section aria-labelledby="tpl-settings-title" className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 shadow-elev-xs xl:sticky xl:top-20">
                    <h2 id="tpl-settings-title" className="m-0 text-h4 text-ink">
                        {c.settingsTitle}
                    </h2>
                    <Field label={c.name} required error={errors.name}>
                        <Input value={values.name} maxLength={140} onChange={setField('name')} />
                    </Field>
                    <Field label={c.signerName} required error={errors.signerName}>
                        <Input value={values.signerName} maxLength={140} onChange={setField('signerName')} />
                    </Field>
                    <Field label={c.signerTitle} error={errors.signerTitle}>
                        <Input value={values.signerTitle} maxLength={140} onChange={setField('signerTitle')} />
                    </Field>
                    <Dropzone
                        label={c.signature}
                        accept=".png,.jpg,.jpeg,image/png,image/jpeg"
                        acceptLabel="PNG / JPG"
                        maxSize={MAX_IMAGE}
                        limitText={c.imageLimit}
                        prompt={c.signaturePrompt}
                        tooLargeLabel={c.imageTooLarge}
                        wrongTypeLabel={c.imageWrongType}
                        file={signature}
                        onFileChange={setSignature}
                        disabled={pending}
                    />
                    <Dropzone
                        label={c.background}
                        accept=".png,.jpg,.jpeg,image/png,image/jpeg"
                        acceptLabel="PNG / JPG"
                        maxSize={MAX_IMAGE}
                        limitText={c.imageLimit}
                        prompt={c.backgroundPrompt}
                        tooLargeLabel={c.imageTooLarge}
                        wrongTypeLabel={c.imageWrongType}
                        file={background}
                        onFileChange={setBackground}
                        disabled={pending}
                    />
                    <div className="flex items-center justify-between gap-3">
                        <span id="default-label" className="text-body text-ink">
                            {c.makeDefault}
                        </span>
                        <Switch aria-labelledby="default-label" checked={values.isDefault} disabled={initial.isDefault} onCheckedChange={(isDefault) => change({ ...values, isDefault })} />
                    </div>
                    <Link href={ROUTES.courses} className="w-fit text-body-sm font-medium text-brand-strong ui-hover:underline">
                        {c.courseBinding}
                    </Link>
                </section>
            </div>

            <PreviewDialog template={previewing && editId ? { id: editId, name: values.name } : null} onClose={() => setPreviewing(false)} onUnauthorized={() => check({ ok: false, status: 401 })} />
            {sessionDialog}
        </AdminShell>
    );
}
