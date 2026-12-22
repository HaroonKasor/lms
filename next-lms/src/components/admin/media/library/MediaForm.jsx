'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { RotateCcw } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, Button, Checkbox, DateRangePicker, Dropzone, ErrorState, Field, Input, Select, Skeleton, Switch, Textarea, buttonClasses, useToast } from '@/components/ui';
import { FormCard } from '@/components/admin/common/FormCard';
import UnsavedChangesGuard from '@/components/admin/common/UnsavedChangesGuard';
import { MEDIA_ROUTES, createYouTubeItem, getMediaItem, headerSafeTitle, listMediaCategories, updateMediaItem, uploadMp4 } from '../api';
import { MediaPreview, MediaThumb, Segmented, TagInput, TypeTag } from '../common';
import { MP4_MAX_BYTES, TITLE_MAX, emptyMediaForm, formFromItem, mediaErrorText, mediaFieldError, mediaPayload, parseYouTubeId, validateMediaForm } from '../model';
import { m } from '../strings';

const fid = (key) => `mf-${key}`;
const ORDER = ['youtube', 'file', 'title', 'tags', 'duration', 'window'];

function focusFirst(keys) {
    const first = ORDER.find((key) => keys.includes(key)) || keys[0];
    if (!first || typeof document === 'undefined') return;
    setTimeout(() => {
        const el = document.getElementById(fid(first));
        el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        const target = el?.matches('input,textarea,button') ? el : el?.querySelector('input,textarea,button');
        target?.focus({ preventScroll: true });
    }, 60);
}

/**
 * Add / edit one media item (Figma MB2 263:3934 YouTube, MB3 263:3339 MP4,
 * MB4 263:4439 upload errors). Full page. A new MP4 is streamed to
 * /items/upload with progress; the header can only carry an ASCII title, so
 * the real (Thai) title and the other fields are saved by a PUT right after.
 */
export default function MediaForm({ user, itemId }) {
    const router = useRouter();
    const toast = useToast();
    const isAdmin = String(user?.role || '').toLowerCase() === 'admin';
    const isNew = !itemId;

    const [load, setLoad] = useState({ status: isNew ? 'ready' : 'loading', item: null, error: null });
    const [form, setForm] = useState(emptyMediaForm);
    const [saved, setSaved] = useState(() => JSON.stringify(emptyMediaForm()));
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const [file, setFile] = useState(null);
    const [upload, setUpload] = useState({ progress: null, failedAt: null });
    const [categories, setCategories] = useState({ status: isAdmin ? 'loading' : 'ready', data: [] });
    const abortRef = useRef(null);

    const applyItem = useCallback((res) => {
        if (res.ok && res.data?.id != null) {
            const next = formFromItem(res.data);
            setForm(next);
            setSaved(JSON.stringify(next));
            setLoad({ status: 'ready', item: res.data, error: null });
        } else setLoad({ status: 'error', item: null, error: res.error });
    }, []);
    const fetchItem = useCallback(() => (itemId ? getMediaItem(itemId).then(applyItem) : Promise.resolve()), [itemId, applyItem]);
    const reload = useCallback(() => {
        setLoad({ status: 'loading', item: null, error: null });
        fetchItem();
    }, [fetchItem]);
    useEffect(() => {
        fetchItem();
    }, [fetchItem]);

    useEffect(() => {
        if (!isAdmin) return undefined;
        let cancelled = false;
        listMediaCategories().then((res) => {
            if (!cancelled) setCategories({ status: res.ok ? 'ready' : 'error', data: Array.isArray(res.data) ? res.data : [] });
        });
        return () => {
            cancelled = true;
        };
    }, [isAdmin]);

    useEffect(() => () => abortRef.current?.abort(), []);

    const update = useCallback((key, value) => {
        setForm((prev) => ({ ...prev, [key]: value }));
        setErrors((prev) => {
            const clears = key === 'from' || key === 'to' || key === 'unlimited' ? 'window' : key;
            if (!(clears in prev)) return prev;
            const next = { ...prev };
            delete next[clears];
            return next;
        });
    }, []);

    const youtubeId = form.type === 'YOUTUBE' ? (isNew ? parseYouTubeId(form.youtube) : form.youtube) : null;
    const categoryOptions = useMemo(() => {
        const list = [{ value: '', label: m.noCategory }, ...categories.data.map((c) => ({ value: String(c.id), label: c.name }))];
        if (form.categoryId && !list.some((o) => o.value === form.categoryId)) list.push({ value: form.categoryId, label: load.item?.category?.name || `#${form.categoryId}` });
        return list;
    }, [categories.data, form.categoryId, load.item]);

    const fail = (errs) => {
        setErrors(errs);
        toast.error(m.toastFix(Object.keys(errs).length));
        focusFirst(Object.keys(errs));
    };

    const showApiError = (res) => {
        const mapped = mediaFieldError(res.error);
        if (mapped) fail({ [mapped.key]: mapped.message });
        else toast.error(mediaErrorText(res));
    };

    async function saveMp4() {
        setUpload({ progress: 0, failedAt: null });
        const controller = new AbortController();
        abortRef.current = controller;
        let last = 0;
        const res = await uploadMp4(file, {
            title: headerSafeTitle(form.title, file?.name),
            categoryId: isAdmin && form.categoryId ? form.categoryId : null,
            signal: controller.signal,
            onProgress: (pct) => {
                last = pct;
                setUpload({ progress: pct, failedAt: null });
            },
        });
        abortRef.current = null;
        if (!res.ok) {
            if (res.error?.code === 'ABORTED') {
                setUpload({ progress: null, failedAt: null });
                return null;
            }
            const network = res.status === 0 || res.status >= 500;
            setUpload({ progress: null, failedAt: network ? last : null });
            if (network) setErrors({ file: m.err.uploadFailed(last) });
            else showApiError(res);
            return null;
        }
        return res.data;
    }

    async function onSave() {
        if (busy) return;
        const errs = validateMediaForm(form, { isNew, file });
        if (Object.keys(errs).length) {
            fail(errs);
            return;
        }
        setBusy(true);
        const body = mediaPayload(form);
        let res;
        if (!isNew) {
            res = await updateMediaItem(itemId, body);
        } else if (form.type === 'YOUTUBE') {
            const { durationSec, ...createBody } = body;
            res = await createYouTubeItem({ ...createBody, youtubeId });
            if (res.ok && durationSec) await updateMediaItem(res.data.id, { ...createBody, durationSec });
        } else {
            const created = await saveMp4();
            if (!created) {
                setBusy(false);
                return;
            }
            res = await updateMediaItem(created.id, body);
            if (!res.ok) {
                setBusy(false);
                setSaved(JSON.stringify(form));
                toast.error(m.err.renameFailed);
                router.replace(MEDIA_ROUTES.libraryEdit(created.id));
                return;
            }
        }
        if (!res.ok) {
            setBusy(false);
            showApiError(res);
            return;
        }
        setSaved(JSON.stringify(form));
        toast.success(isNew ? m.created : m.saved);
        router.push(MEDIA_ROUTES.library);
    }

    const shell = {
        user,
        activeHref: MEDIA_ROUTES.library,
        title: isNew ? m.addTitle : form.title || m.editTitle,
        breadcrumb: <Breadcrumb items={[{ label: m.breadcrumbMedia, href: MEDIA_ROUTES.library }]} />,
    };

    if (load.status === 'loading') {
        return (
            <AdminShell {...shell} title={m.editTitle}>
                <div aria-busy="true" className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_400px]">
                    <Skeleton height={520} className="w-full" rounded="rounded-card" />
                    <Skeleton height={320} className="w-full" rounded="rounded-card" />
                </div>
            </AdminShell>
        );
    }
    if (load.status === 'error') {
        const final = load.error?.code === 'NOT_FOUND' || load.error?.code === 'FORBIDDEN';
        return (
            <AdminShell {...shell} title={m.editTitle}>
                <div className="rounded-card border border-line bg-surface">
                    <ErrorState title={m.loadItemError} message={m.code[load.error?.code] || load.error?.message} onRetry={final ? undefined : reload} />
                    {final ? (
                        <div className="flex justify-center pb-8">
                            <Link href={MEDIA_ROUTES.library} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                                {m.backToMedia}
                            </Link>
                        </div>
                    ) : null}
                </div>
            </AdminShell>
        );
    }

    const item = load.item;
    const dirty = JSON.stringify(form) !== saved || Boolean(file);
    const uploading = typeof upload.progress === 'number';
    const previewItem = isNew ? (youtubeId ? { type: 'YOUTUBE', youtubeId } : null) : item;
    const hadDates = Boolean(item && (item.availableFrom || item.availableUntil));

    return (
        <AdminShell
            {...shell}
            actions={
                <>
                    <Link href={MEDIA_ROUTES.library} className={buttonClasses({ variant: 'secondary' })}>
                        {m.cancel}
                    </Link>
                    <Button onClick={onSave} loading={busy}>
                        {m.save}
                    </Button>
                </>
            }
        >
            <UnsavedChangesGuard when={dirty && !busy} />
            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_400px]">
                <FormCard title={m.cardInfo}>
                    {isNew ? (
                        <Segmented
                            id={fid('type')}
                            label={m.mediaType}
                            required
                            value={form.type}
                            disabled={busy}
                            onChange={(value) => {
                                update('type', value);
                                setErrors({});
                            }}
                            options={[
                                { value: 'YOUTUBE', label: m.typeYoutube },
                                { value: 'MP4', label: m.typeMp4 },
                            ]}
                        />
                    ) : (
                        <div className="flex items-center gap-3">
                            <span className="text-body-sm font-medium text-ink">{m.mediaType}</span>
                            <TypeTag type={item.type} />
                        </div>
                    )}

                    {form.type === 'YOUTUBE' ? (
                        <>
                            <Field id={fid('youtube')} label={m.youtubeUrl} required={isNew} disabled={!isNew} error={errors.youtube}>
                                <Input
                                    value={isNew ? form.youtube : `https://youtu.be/${form.youtube}`}
                                    readOnly={!isNew}
                                    maxLength={300}
                                    autoComplete="off"
                                    spellCheck={false}
                                    placeholder="https://youtu.be/…"
                                    className="font-mono text-body-sm"
                                    onChange={(e) => update('youtube', e.target.value)}
                                />
                            </Field>
                            {isNew && youtubeId ? (
                                <div className="flex items-center gap-4 rounded-panel border border-line bg-subtle p-3">
                                    <MediaThumb item={{ type: 'YOUTUBE', youtubeId }} width={144} />
                                    <div className="flex min-w-0 flex-col gap-1.5">
                                        <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">{form.title.trim() || youtubeId}</span>
                                        <span className="flex flex-wrap items-center gap-2">
                                            <TypeTag type="YOUTUBE" />
                                            {form.duration && !errors.duration ? <span className="font-mono text-body-sm text-ink-2">{form.duration}</span> : null}
                                        </span>
                                    </div>
                                </div>
                            ) : null}
                        </>
                    ) : isNew ? (
                        <div id={fid('file')} className="flex flex-col gap-2">
                            <Dropzone
                                label={m.file}
                                required
                                accept=".mp4,video/mp4"
                                acceptLabel=".mp4"
                                maxSize={MP4_MAX_BYTES}
                                limitText={`${m.fileLimit} · ${formatLimitGb(MP4_MAX_BYTES)}`}
                                file={file}
                                progress={upload.progress ?? undefined}
                                error={errors.file}
                                disabled={busy && !uploading}
                                onCancel={() => abortRef.current?.abort()}
                                onFileChange={(picked) => {
                                    setFile(picked);
                                    setUpload({ progress: null, failedAt: null });
                                    setErrors((prev) => ({ ...prev, file: undefined }));
                                    if (picked && !form.title.trim()) update('title', picked.name.replace(/\.mp4$/i, '').slice(0, TITLE_MAX));
                                }}
                            />
                            {upload.failedAt !== null && file ? (
                                <div>
                                    <Button size="sm" variant="secondary" leadingIcon={RotateCcw} onClick={onSave} disabled={busy}>
                                        {m.retry}
                                    </Button>
                                </div>
                            ) : null}
                        </div>
                    ) : (
                        <MediaPreview item={item} title={form.title} />
                    )}

                    <Field id={fid('title')} label={m.title} required error={errors.title}>
                        <Input value={form.title} maxLength={TITLE_MAX} placeholder={m.titlePlaceholder} onChange={(e) => update('title', e.target.value)} />
                    </Field>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        {isAdmin ? (
                            <Field id={fid('category')} label={m.category}>
                                {categories.status === 'loading' ? (
                                    <Skeleton height={40} className="w-full" rounded="rounded-control" />
                                ) : (
                                    <Select options={categoryOptions} value={form.categoryId} onChange={(value) => update('categoryId', value)} placeholder={m.noCategory} />
                                )}
                            </Field>
                        ) : null}
                        <Field id={fid('duration')} label={m.duration} error={errors.duration}>
                            <Input inputMode="numeric" maxLength={8} placeholder="08:42" value={form.duration} className="font-mono tabular-nums" onChange={(e) => update('duration', e.target.value.replace(/[^\d:]/g, ''))} />
                        </Field>
                    </div>
                    <Field id={fid('description')} label={m.description}>
                        <Textarea value={form.description} rows={3} maxLength={5000} onChange={(e) => update('description', e.target.value)} />
                    </Field>
                    <Field id={fid('tags')} label={m.tags} error={errors.tags}>
                        <TagInput id={fid('tags-input')} value={form.tags} onChange={(tags) => update('tags', tags)} placeholder={m.tagsPlaceholder} invalid={Boolean(errors.tags)} />
                    </Field>
                </FormCard>

                <div className="flex min-w-0 flex-col gap-5">
                    {!isNew && form.type === 'YOUTUBE' ? (
                        <FormCard title={m.edVideo}>
                            <MediaPreview item={item} title={form.title} />
                        </FormCard>
                    ) : null}
                    <FormCard title={m.cardCover}>
                        <div className="flex items-center gap-4">
                            <MediaThumb item={previewItem || item || { type: form.type }} width={160} />
                            <span className="text-body text-ink-2">{m.coverFromVideo}</span>
                        </div>
                    </FormCard>
                    <FormCard title={m.cardPublish}>
                        <Field id={fid('window')} label={m.window} disabled={form.unlimited} error={errors.window}>
                            <DateRangePicker
                                value={{ from: form.unlimited ? null : form.from, to: form.unlimited ? null : form.to }}
                                onChange={(range) => {
                                    update('from', range?.from || null);
                                    update('to', range?.to || null);
                                }}
                                placeholder={m.unlimited}
                                presets={false}
                            />
                        </Field>
                        <Checkbox
                            label={m.unlimitedTime}
                            checked={form.unlimited}
                            // The API cannot clear dates once set (PUT treats null as "unchanged").
                            disabled={hadDates}
                            onChange={(e) => update('unlimited', e.target.checked)}
                        />
                        <div className="flex flex-col gap-2">
                            <span className="text-body-sm font-medium text-ink">{m.status}</span>
                            <Switch checked={form.active} onCheckedChange={(on) => update('active', on)} label={m.active} />
                        </div>
                    </FormCard>
                </div>
            </div>
        </AdminShell>
    );
}

function formatLimitGb(bytes) {
    const gb = bytes / (1024 * 1024 * 1024);
    return Number.isInteger(gb) ? `สูงสุด ${gb} GB` : `สูงสุด ${Math.round(bytes / (1024 * 1024))} MB`;
}

