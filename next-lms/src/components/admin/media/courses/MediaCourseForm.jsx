'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronUp, ExternalLink, Eye, Link2, Plus, Search, X } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, Button, Checkbox, DateRangePicker, ErrorState, Field, Input, Modal, RadioGroup, Select, Skeleton, StatusPill, Switch, Textarea, buttonClasses, useToast } from '@/components/ui';
import { cx, focusRing } from '@/components/ui/cx';
import { FormCard } from '@/components/admin/common/FormCard';
import UnsavedChangesGuard from '@/components/admin/common/UnsavedChangesGuard';
import {
    MEDIA_ROUTES,
    bindCourseToMedia,
    createMediaCourse,
    getMediaCourse,
    listAuthoredCourses,
    listMediaCategories,
    listPickerItems,
    setMediaCourseItems,
    updateMediaCourse,
} from '../api';
import { MediaThumb, Segmented, TypeTag } from '../common';
import { TITLE_MAX, bindingStatus, courseBody, emptyCourseForm, formFromMediaCourse, formatDuration, mediaErrorText, move, totalSeconds, validateCourseForm } from '../model';
import { m } from '../strings';

const fid = (key) => `mc-${key}`;
const itemKey = (item) => String(item.id);

/** Picker (Figma MD3 161:2123): active items not yet in the course; short, so a modal. */
function MediaPicker({ taken, onClose, onAdd }) {
    const [state, setState] = useState({ status: 'loading', items: [], error: null });
    const [q, setQ] = useState('');
    const [picked, setPicked] = useState(() => new Set());
    const searchRef = useRef(null);

    const apply = useCallback((res) => {
        if (res.ok && Array.isArray(res.data)) setState({ status: 'ready', items: res.data, error: null });
        else setState({ status: 'error', items: [], error: res.error?.message || null });
    }, []);
    const fetchItems = useCallback(() => listPickerItems().then(apply), [apply]);
    useEffect(() => {
        fetchItems();
    }, [fetchItems]);

    const visible = useMemo(() => {
        const needle = q.trim().toLocaleLowerCase('th');
        return state.items.filter((item) => !taken.has(itemKey(item)) && (!needle || item.title.toLocaleLowerCase('th').includes(needle)));
    }, [state.items, taken, q]);

    const toggle = (id, on) =>
        setPicked((prev) => {
            const next = new Set(prev);
            if (on) next.add(id);
            else next.delete(id);
            return next;
        });

    const add = () => onAdd(state.items.filter((item) => picked.has(itemKey(item))));

    return (
        <Modal
            open
            onClose={onClose}
            title={m.mcAddItems}
            size="md"
            initialFocusRef={searchRef}
            footer={
                <div className="flex w-full items-center justify-between gap-3">
                    <span className="text-body-sm text-ink-2 tabular-nums" aria-live="polite">
                        {m.mcPickerSelected(picked.size)}
                    </span>
                    <span className="flex gap-2">
                        <Button variant="secondary" onClick={onClose}>
                            {m.cancel}
                        </Button>
                        <Button disabled={!picked.size} onClick={add}>
                            {m.mcPickerAdd(picked.size)}
                        </Button>
                    </span>
                </div>
            }
        >
            <div className="flex flex-col gap-3">
                <Input ref={searchRef} type="search" leadingIcon={Search} aria-label={m.mcPickerSearch} placeholder={m.mcPickerSearch} value={q} maxLength={100} onChange={(e) => setQ(e.target.value)} />
                {state.status === 'loading' ? (
                    <div aria-busy="true" className="flex flex-col gap-2">
                        {[0, 1, 2].map((i) => (
                            <Skeleton key={i} height={48} className="w-full" rounded="rounded-panel" />
                        ))}
                    </div>
                ) : state.status === 'error' ? (
                    <ErrorState title={m.failed} message={state.error} onRetry={() => { setState({ status: 'loading', items: [], error: null }); fetchItems(); }} />
                ) : visible.length === 0 ? (
                    <p className="m-0 py-6 text-center text-body text-ink-2">{m.mcPickerEmpty}</p>
                ) : (
                    <ul className="m-0 flex max-h-[50vh] list-none flex-col overflow-y-auto rounded-panel border border-line p-0">
                        {visible.map((item) => (
                            <li key={item.id} className="flex items-center gap-3 border-b border-line-subtle px-3 py-2.5 last:border-b-0">
                                <Checkbox checked={picked.has(itemKey(item))} onChange={(e) => toggle(itemKey(item), e.target.checked)} label={<span className="[overflow-wrap:anywhere]">{item.title}</span>} className="min-w-0 flex-1" />
                                <TypeTag type={item.type} />
                                <span className="w-14 shrink-0 text-right font-mono text-body-sm tabular-nums text-ink-2">{item.durationSec ? formatDuration(item.durationSec) : '—'}</span>
                            </li>
                        ))}
                    </ul>
                )}
            </div>
        </Modal>
    );
}

/** "คอร์สที่ใช้คอร์สสื่อนี้": bind to a MEDIA-type course, open it, preview as a learner. */
function BindingCard({ mediaCourseId, courses, onBound }) {
    const toast = useToast();
    const [choice, setChoice] = useState('');
    const [busy, setBusy] = useState(false);

    if (courses.status === 'loading') return <Skeleton height={120} className="w-full" rounded="rounded-card" />;
    const list = courses.data;
    const bound = list.find((c) => c.authoringType === 'MEDIA' && String(c.mediaCourseId) === String(mediaCourseId)) || null;
    const free = list.filter((c) => c.authoringType === 'MEDIA' && c.mediaCourseId == null);

    const bind = async () => {
        if (busy || !choice) return;
        setBusy(true);
        const res = await bindCourseToMedia(choice, mediaCourseId);
        setBusy(false);
        if (!res.ok) {
            toast.error(mediaErrorText(res));
            return;
        }
        toast.success(m.mcBound);
        onBound();
    };

    return (
        <FormCard title={m.mcBindHeading}>
            {bound ? (
                <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="min-w-0 font-medium text-ink [overflow-wrap:anywhere]">{bound.title}</span>
                        <StatusPill tone={bindingStatus(bound) === 'published' ? 'success' : 'neutral'}>{m.mcStatus[bindingStatus(bound)]}</StatusPill>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <a href={MEDIA_ROUTES.learnerPlay(bound.id)} target="_blank" rel="noopener noreferrer" className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                            <Eye aria-hidden="true" size={16} />
                            {m.mcPreview}
                        </a>
                        <Link href={MEDIA_ROUTES.courseAdminEdit(bound.id)} className={buttonClasses({ variant: 'ghost', size: 'sm' })}>
                            <ExternalLink aria-hidden="true" size={16} />
                            {m.mcOpenCourse}
                        </Link>
                    </div>
                </>
            ) : (
                <>
                    <span className="text-body text-ink-2">{m.mcNotBound}</span>
                    {free.length ? (
                        <div className="flex flex-col gap-2 sm:flex-row">
                            <div className="min-w-0 flex-1">
                                <Select aria-label={m.mcBindPick} placeholder={m.mcBindPick} options={free.map((c) => ({ value: String(c.id), label: c.title }))} value={choice} onChange={setChoice} />
                            </div>
                            <Button variant="secondary" leadingIcon={Link2} disabled={!choice} loading={busy} onClick={bind}>
                                {m.mcBind}
                            </Button>
                        </div>
                    ) : (
                        <p className="m-0 text-body-sm text-ink-3">{m.mcBindNone}</p>
                    )}
                    <Link href="/admin-dashboard/learn/course?new=1" className={cx(buttonClasses({ variant: 'ghost', size: 'sm' }), 'self-start')}>
                        <Plus aria-hidden="true" size={16} />
                        {m.mcNewCourse}
                    </Link>
                </>
            )}
        </FormCard>
    );
}

/**
 * Create / edit a media course (Figma MD2 160:6823). Full page. Items keep
 * the order shown (PUT /courses/[id]/items replaces the list in that order);
 * seek policy and completion rule are saved with the course. A new course
 * opens in edit mode after saving so it can be bound to a course.
 */
export default function MediaCourseForm({ user, courseId }) {
    const router = useRouter();
    const toast = useToast();
    const isAdmin = String(user?.role || '').toLowerCase() === 'admin';
    const isNew = !courseId;

    const [load, setLoad] = useState({ status: isNew ? 'ready' : 'loading', course: null, error: null });
    const [form, setForm] = useState(emptyCourseForm);
    const [items, setItems] = useState([]);
    const [saved, setSaved] = useState(() => JSON.stringify({ form: emptyCourseForm(), items: [] }));
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const [picker, setPicker] = useState(false);
    const [categories, setCategories] = useState({ status: isAdmin ? 'loading' : 'ready', data: [] });
    const [courses, setCourses] = useState({ status: 'loading', data: [] });

    const applyCourse = useCallback((res) => {
        if (res.ok && res.data?.id != null) {
            const next = formFromMediaCourse(res.data);
            const list = (res.data.items || []).map((row) => row.mediaItem).filter(Boolean);
            setForm(next);
            setItems(list);
            setSaved(JSON.stringify({ form: next, items: list.map(itemKey) }));
            setLoad({ status: 'ready', course: res.data, error: null });
        } else setLoad({ status: 'error', course: null, error: res.error });
    }, []);
    const fetchCourse = useCallback(() => (courseId ? getMediaCourse(courseId).then(applyCourse) : Promise.resolve()), [courseId, applyCourse]);
    const reload = useCallback(() => {
        setLoad({ status: 'loading', course: null, error: null });
        fetchCourse();
    }, [fetchCourse]);
    useEffect(() => {
        fetchCourse();
    }, [fetchCourse]);

    const fetchCourses = useCallback(
        () =>
            listAuthoredCourses().then((res) => {
                setCourses({ status: 'ready', data: res.ok && Array.isArray(res.data?.courses) ? res.data.courses : [] });
            }),
        [],
    );
    useEffect(() => {
        if (!isNew) fetchCourses();
    }, [isNew, fetchCourses]);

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

    const update = useCallback((key, value) => {
        setForm((prev) => ({ ...prev, [key]: value }));
        setErrors((prev) => {
            const clears = key === 'from' || key === 'to' || key === 'unlimited' ? 'window' : key === 'completionMode' ? 'completionPercent' : key;
            if (!(clears in prev)) return prev;
            const next = { ...prev };
            delete next[clears];
            return next;
        });
    }, []);

    const categoryOptions = useMemo(() => {
        const list = [{ value: '', label: m.noCategory }, ...categories.data.map((c) => ({ value: String(c.id), label: c.name }))];
        if (form.categoryId && !list.some((o) => o.value === form.categoryId)) list.push({ value: form.categoryId, label: `#${form.categoryId}` });
        return list;
    }, [categories.data, form.categoryId]);

    const taken = useMemo(() => new Set(items.map(itemKey)), [items]);

    async function onSave() {
        if (busy) return;
        const errs = validateCourseForm(form);
        if (Object.keys(errs).length) {
            setErrors(errs);
            toast.error(m.toastFix(Object.keys(errs).length));
            const first = ['title', 'window', 'completionPercent'].find((k) => errs[k]);
            setTimeout(() => {
                const el = document.getElementById(fid(first));
                el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
                (el?.matches('input') ? el : el?.querySelector('input'))?.focus({ preventScroll: true });
            }, 60);
            return;
        }
        setBusy(true);
        const body = courseBody(form, { withCategory: isAdmin, categoryId: load.course?.categoryId ?? null });
        const res = isNew ? await createMediaCourse(body) : await updateMediaCourse(courseId, body);
        if (!res.ok) {
            setBusy(false);
            if (res.error?.code === 'INVALID_TITLE') setErrors({ title: m.mcErr.title });
            else if (res.error?.code === 'INVALID_COMPLETION') setErrors({ completionPercent: m.mcErr.percent });
            toast.error(mediaErrorText(res));
            return;
        }
        const id = isNew ? res.data.id : courseId;
        const savedItems = JSON.parse(saved).items;
        const ids = items.map(itemKey);
        if (isNew ? ids.length : JSON.stringify(ids) !== JSON.stringify(savedItems)) {
            const put = await setMediaCourseItems(id, ids.map(Number));
            if (!put.ok) {
                setBusy(false);
                toast.error(mediaErrorText(put));
                if (isNew) router.replace(MEDIA_ROUTES.courseEdit(id));
                return;
            }
        }
        setSaved(JSON.stringify({ form, items: ids }));
        setBusy(false);
        if (isNew) {
            toast.success(m.mcCreated);
            router.replace(MEDIA_ROUTES.courseEdit(id));
            return;
        }
        toast.success(m.mcSaved);
        router.push(MEDIA_ROUTES.courses);
    }

    const shell = {
        user,
        activeHref: MEDIA_ROUTES.courses,
        title: isNew ? m.mcAddTitle : form.title || m.mcTitle,
        breadcrumb: <Breadcrumb items={[{ label: m.breadcrumbCourses, href: MEDIA_ROUTES.courses }]} />,
    };

    if (load.status === 'loading') {
        return (
            <AdminShell {...shell} title={m.mcTitle}>
                <div aria-busy="true" className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_400px]">
                    <Skeleton height={520} className="w-full" rounded="rounded-card" />
                    <Skeleton height={420} className="w-full" rounded="rounded-card" />
                </div>
            </AdminShell>
        );
    }
    if (load.status === 'error') {
        const final = load.error?.code === 'NOT_FOUND' || load.error?.code === 'FORBIDDEN';
        return (
            <AdminShell {...shell} title={m.mcTitle}>
                <div className="rounded-card border border-line bg-surface">
                    <ErrorState title={m.mcLoadError} message={m.code[load.error?.code] || load.error?.message} onRetry={final ? undefined : reload} />
                    {final ? (
                        <div className="flex justify-center pb-8">
                            <Link href={MEDIA_ROUTES.courses} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                                {m.breadcrumbCourses}
                            </Link>
                        </div>
                    ) : null}
                </div>
            </AdminShell>
        );
    }

    const dirty = JSON.stringify({ form, items: items.map(itemKey) }) !== saved;
    const total = totalSeconds(items);
    const iconBtn = cx('inline-flex size-8 shrink-0 items-center justify-center rounded-control text-ink-2 ui-hover:bg-muted ui-hover:text-ink disabled:cursor-not-allowed disabled:opacity-40', focusRing);

    return (
        <AdminShell
            {...shell}
            actions={
                <>
                    <Link href={MEDIA_ROUTES.courses} className={buttonClasses({ variant: 'secondary' })}>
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
                <div className="flex min-w-0 flex-col gap-5">
                    <FormCard title={m.mcCardInfo}>
                        <div className={cx('grid grid-cols-1 gap-4', isAdmin && 'sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]')}>
                            <Field id={fid('title')} label={m.mcName} required error={errors.title}>
                                <Input value={form.title} maxLength={TITLE_MAX} onChange={(e) => update('title', e.target.value)} />
                            </Field>
                            {isAdmin ? (
                                <Field id={fid('category')} label={m.category}>
                                    {categories.status === 'loading' ? (
                                        <Skeleton height={40} className="w-full" rounded="rounded-control" />
                                    ) : (
                                        <Select options={categoryOptions} value={form.categoryId} onChange={(value) => update('categoryId', value)} placeholder={m.noCategory} />
                                    )}
                                </Field>
                            ) : null}
                        </div>
                        <Field id={fid('description')} label={m.description}>
                            <Textarea value={form.description} rows={3} maxLength={5000} onChange={(e) => update('description', e.target.value)} />
                        </Field>
                    </FormCard>

                    <FormCard
                        title={m.mcCardItems}
                        extra={
                            <>
                                <span className="rounded-[6px] bg-muted px-2 py-0.5 text-caption font-medium tabular-nums text-ink-2">{items.length.toLocaleString('th-TH')}</span>
                                <Button size="sm" variant="secondary" leadingIcon={Plus} onClick={() => setPicker(true)} className="ml-auto">
                                    {m.mcAddItems}
                                </Button>
                            </>
                        }
                    >
                        {items.length === 0 ? (
                            <p className="m-0 py-6 text-center text-body text-ink-2">{m.mcItemsEmpty}</p>
                        ) : (
                            <ol className="m-0 flex list-none flex-col rounded-panel border border-line p-0" aria-label={m.mcCardItems}>
                                {items.map((item, index) => (
                                    <li key={item.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 border-b border-line-subtle px-3 py-2.5 last:border-b-0 sm:flex-nowrap">
                                        <span className="flex shrink-0 flex-col">
                                            <button type="button" className={iconBtn} aria-label={m.mcMoveUp(item.title)} disabled={index === 0} onClick={() => setItems((prev) => move(prev, index, -1))}>
                                                <ChevronUp aria-hidden="true" size={16} />
                                            </button>
                                            <button type="button" className={iconBtn} aria-label={m.mcMoveDown(item.title)} disabled={index === items.length - 1} onClick={() => setItems((prev) => move(prev, index, 1))}>
                                                <ChevronDown aria-hidden="true" size={16} />
                                            </button>
                                        </span>
                                        <span className="w-5 shrink-0 text-center text-body-sm tabular-nums text-ink-3">{index + 1}</span>
                                        <MediaThumb item={item} />
                                        <span className="min-w-0 flex-1 basis-[160px] font-medium text-ink [overflow-wrap:anywhere]">{item.title}</span>
                                        <span className="flex shrink-0 items-center gap-2">
                                            {item.active === false ? <StatusPill tone="neutral">{m.inactive}</StatusPill> : null}
                                            <TypeTag type={item.type} />
                                            <span className="w-14 text-right font-mono text-body-sm tabular-nums text-ink-2">{item.durationSec ? formatDuration(item.durationSec) : '—'}</span>
                                            <button type="button" className={iconBtn} aria-label={m.mcRemoveItem(item.title)} onClick={() => setItems((prev) => prev.filter((x) => x.id !== item.id))}>
                                                <X aria-hidden="true" size={16} />
                                            </button>
                                        </span>
                                    </li>
                                ))}
                            </ol>
                        )}
                        <div className="flex items-center justify-between text-body-sm text-ink-2">
                            <span className="tabular-nums">{m.nClips(items.length)}</span>
                            <span>
                                {m.mcTotal} <span className="font-mono font-medium tabular-nums text-ink">{formatDuration(total)}</span>
                            </span>
                        </div>
                    </FormCard>
                </div>

                <div className="flex min-w-0 flex-col gap-5">
                    <FormCard title={m.mcCardCover}>
                        <MediaThumb item={load.course?.coverPath ? { thumbnailPath: load.course.coverPath } : items[0] || null} width={160} fluid className="rounded-panel" />
                        {!load.course?.coverPath ? <span className="text-body-sm text-ink-2">{m.mcCoverFirst}</span> : null}
                    </FormCard>

                    <FormCard title={m.mcCardAccess}>
                        <div className="flex items-center justify-between gap-4">
                            <label htmlFor={fid('public')} className="text-body text-ink">
                                {m.mcIsPublic}
                            </label>
                            <Switch id={fid('public')} checked={form.isPublic} onCheckedChange={(on) => update('isPublic', on)} />
                        </div>
                        <hr className="m-0 border-0 border-t border-line-subtle" />
                        <Field id={fid('window')} label={m.mcWindow} disabled={form.unlimited} error={errors.window}>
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
                        <Checkbox label={m.unlimitedTime} checked={form.unlimited} onChange={(e) => update('unlimited', e.target.checked)} />
                        <hr className="m-0 border-0 border-t border-line-subtle" />
                        <Segmented
                            id={fid('seek')}
                            label={m.mcSeek}
                            value={form.seekPolicy}
                            onChange={(value) => update('seekPolicy', value)}
                            options={[
                                { value: 'FREE', label: m.mcSeekFree },
                                { value: 'NO_SKIP_UNWATCHED', label: m.mcSeekNoSkip },
                            ]}
                        />
                        <hr className="m-0 border-0 border-t border-line-subtle" />
                        <RadioGroup
                            name={fid('completion')}
                            label={m.mcCompletion}
                            value={form.completionMode}
                            onChange={(value) => update('completionMode', value)}
                            options={[
                                { value: 'ALL_ITEMS', label: m.mcCompleteAll },
                                { value: 'PERCENT', label: `${m.mcCompletePercent} ${form.completionPercent || '…'}${m.mcPercentSuffix}` },
                            ]}
                        />
                        {form.completionMode === 'PERCENT' ? (
                            <Field id={fid('completionPercent')} label={m.mcPercentLabel} required error={errors.completionPercent}>
                                <div className="flex items-center gap-2.5">
                                    <Input inputMode="numeric" maxLength={3} value={form.completionPercent} onChange={(e) => update('completionPercent', e.target.value.replace(/\D/g, ''))} className="!w-20 text-center tabular-nums" />
                                    <span className="text-body text-ink">{m.mcPercentSuffix}</span>
                                </div>
                            </Field>
                        ) : null}
                    </FormCard>

                    {!isNew ? (
                        <BindingCard
                            mediaCourseId={courseId}
                            courses={courses}
                            onBound={() => {
                                setCourses((prev) => ({ ...prev, status: 'loading' }));
                                fetchCourses();
                            }}
                        />
                    ) : null}
                </div>
            </div>

            {picker ? (
                <MediaPicker
                    taken={taken}
                    onClose={() => setPicker(false)}
                    onAdd={(added) => {
                        setItems((prev) => [...prev, ...added.filter((item) => !prev.some((x) => x.id === item.id))]);
                        setPicker(false);
                    }}
                />
            ) : null}
        </AdminShell>
    );
}
