'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
    ArrowDown,
    ArrowUp,
    CircleCheck,
    CircleHelp,
    Copy,
    Eye,
    FileCheck,
    Heading,
    ImageIcon,
    Plus,
    TriangleAlert,
    Trash2,
    Type,
    Undo2,
    Upload,
    Video,
    X,
} from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import {
    Breadcrumb,
    Button,
    Checkbox,
    ConfirmDialog,
    ErrorState,
    Field,
    FieldError,
    Input,
    Menu,
    Skeleton,
    StatusPill,
    Tabs,
    Tab,
    TabList,
    TabPanel,
    Textarea,
    buttonClasses,
    cx,
    useToast,
} from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import UnsavedChangesGuard from '@/components/admin/common/UnsavedChangesGuard';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { IMAGE_REF, packageImageUrl } from '@/components/player/package/markdown';
import PackagePreview from './PackagePreview';
import PublishDialog from './PublishDialog';
import UsageBlocked from './UsageBlocked';
import { ROUTES, createPage, deletePage, getPackage, listCourses, reorderPages, unpublishPackage, updatePage, uploadImage } from './api';
import {
    LIMITS,
    applySavedIds,
    imageBlock,
    moveItem,
    newKey,
    newPage,
    pageFromApi,
    pageSignature,
    pageToApi,
    questionIdsByKey,
    quizBlock,
    quizKeys,
    textBlock,
    validatePages,
} from './blocks';
import { lp } from './strings';

const IMAGE_TYPES = ['image/png', 'image/jpeg', 'image/webp'];
const IMAGE_MAX = 5 * 1024 * 1024;

/** Value picker drawn as a segmented track (Figma P2.1 ชนิดข้อความ); native radios underneath. */
function Segmented({ label, value, options, onChange, disabled }) {
    return (
        <fieldset className="m-0 flex min-w-0 flex-col gap-1.5 border-0 p-0">
            <legend className="mb-1.5 p-0 text-body-sm font-medium text-ink">{label}</legend>
            <div className="grid auto-cols-fr grid-flow-col gap-1 rounded-control bg-muted p-1">
                {options.map((option) => (
                    <label
                        key={option.value}
                        className={cx(
                            'relative flex h-9 cursor-pointer items-center justify-center rounded-control-sm px-2 text-body-sm font-medium',
                            colorTransition,
                            'has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus',
                            value === option.value ? 'bg-surface text-ink shadow-elev-xs' : 'text-ink-2 ui-hover:text-ink',
                            disabled && 'cursor-not-allowed opacity-60',
                        )}
                    >
                        <input type="radio" className="sr-only" checked={value === option.value} disabled={disabled} onChange={() => onChange(option.value)} />
                        {option.label}
                    </label>
                ))}
            </div>
        </fieldset>
    );
}

/** Grows with its text so the canvas reads like the page (no inner scrollbars). */
function AutoText({ value, onChange, className, ...rest }) {
    const ref = useRef(null);
    useEffect(() => {
        const el = ref.current;
        if (!el) return;
        el.style.height = 'auto';
        el.style.height = `${el.scrollHeight}px`;
    }, [value]);
    return (
        <textarea
            ref={ref}
            rows={1}
            value={value}
            onChange={(event) => onChange(event.target.value)}
            className={cx('block w-full resize-none overflow-hidden border-0 bg-transparent p-0 text-ink outline-none placeholder:text-ink-3', className)}
            {...rest}
        />
    );
}

function imageSrc(block, packageId) {
    if (block.localUrl) return block.localUrl;
    return block.ref && IMAGE_REF.test(block.ref) ? packageImageUrl(packageId, block.ref) : null;
}

function BlockView({ block, packageId, onText, error }) {
    if (block.kind === 'text') {
        const heading = block.style === 'heading';
        return (
            <AutoText
                aria-label={lp.textLabel(block.style)}
                value={block.text}
                maxLength={20000}
                onChange={onText}
                placeholder={heading ? lp.headingPlaceholder : lp.textPlaceholder}
                className={heading ? 'text-h3 font-semibold' : 'text-body-lg leading-7'}
            />
        );
    }
    if (block.kind === 'image') {
        const src = imageSrc(block, packageId);
        return (
            <figure className="m-0 flex flex-col gap-2">
                {src ? (
                    <img src={src} alt={block.caption} className="max-h-[360px] w-full rounded-control bg-muted object-contain" />
                ) : (
                    <span className="flex h-44 w-full items-center justify-center rounded-control bg-muted text-ink-3">
                        <ImageIcon aria-hidden="true" size={32} strokeWidth={1.5} />
                        <span className="sr-only">{lp.imageEmpty}</span>
                    </span>
                )}
                {block.caption ? <figcaption className="text-caption text-ink-3">{block.caption}</figcaption> : null}
            </figure>
        );
    }
    const correct = new Set(block.correct);
    return (
        <div className="flex flex-col gap-3">
            <span className="inline-flex w-fit items-center gap-1 rounded-tag bg-brand-soft px-2 py-0.5 text-caption font-medium text-brand-strong">
                <CircleHelp aria-hidden="true" size={14} />
                {lp.quizBadge}
            </span>
            <p className="m-0 text-body font-semibold text-ink">{block.question || lp.question}</p>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
                {block.options.map((option, i) => (
                    <li
                        key={option.key}
                        className={cx('flex min-h-10 items-center gap-2.5 rounded-control border px-3 py-2 text-body-sm', correct.has(option.key) ? 'border-brand text-ink' : 'border-line text-ink-2')}
                    >
                        {correct.has(option.key) ? <CircleCheck aria-hidden="true" size={16} className="shrink-0 text-brand" /> : <span aria-hidden="true" className="size-4 shrink-0 rounded-pill border border-line-input" />}
                        <span className="min-w-0 break-words">{option.text || lp.option(i + 1)}</span>
                    </li>
                ))}
            </ul>
            <FieldError>{error}</FieldError>
        </div>
    );
}

function QuizSettings({ block, update, error, disabled }) {
    const setType = (type) => {
        if (type === 'truefalse') update({ type, options: [{ key: newKey('o'), text: lp.trueLabel }, { key: newKey('o'), text: lp.falseLabel }], correct: [] });
        else update({ type, correct: type === 'multi' ? block.correct : block.correct.slice(0, 1) });
    };
    const multi = block.type === 'multi';
    const toggleCorrect = (key) => {
        if (multi) update({ correct: block.correct.includes(key) ? block.correct.filter((k) => k !== key) : [...block.correct, key] });
        else update({ correct: [key] });
    };
    return (
        <div className="flex flex-col gap-4">
            <Field label={lp.question} required>
                <Textarea value={block.question} maxLength={LIMITS.question} onChange={(event) => update({ question: event.target.value })} disabled={disabled} />
            </Field>
            <Segmented label={lp.questionType} value={block.type} disabled={disabled} onChange={setType} options={Object.entries(lp.questionTypes).map(([value, label]) => ({ value, label }))} />
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
                <legend className="mb-2 p-0 text-body-sm font-medium text-ink">{lp.options}</legend>
                {block.options.map((option, i) => (
                    <div key={option.key} className="flex items-center gap-2">
                        <Checkbox aria-label={lp.markCorrect(i + 1)} checked={block.correct.includes(option.key)} onChange={() => toggleCorrect(option.key)} disabled={disabled} />
                        <Input
                            aria-label={lp.option(i + 1)}
                            value={option.text}
                            maxLength={LIMITS.option}
                            disabled={disabled || block.type === 'truefalse'}
                            onChange={(event) => update({ options: block.options.map((o) => (o.key === option.key ? { ...o, text: event.target.value } : o)) })}
                        />
                        {block.type === 'truefalse' ? null : (
                            <Button
                                variant="ghost"
                                size="sm"
                                icon={X}
                                aria-label={lp.removeOption(i + 1)}
                                disabled={disabled || block.options.length <= 2}
                                onClick={() => update({ options: block.options.filter((o) => o.key !== option.key), correct: block.correct.filter((k) => k !== option.key) })}
                            />
                        )}
                    </div>
                ))}
                {block.type === 'truefalse' ? null : (
                    <div>
                        <Button
                            variant="ghost"
                            size="sm"
                            leadingIcon={Plus}
                            disabled={disabled || block.options.length >= LIMITS.options}
                            onClick={() => update({ options: [...block.options, { key: newKey('o'), text: '' }] })}
                        >
                            {lp.addOption}
                        </Button>
                    </div>
                )}
                <FieldError>{error}</FieldError>
            </fieldset>
            <Field label={lp.feedback}>
                <Textarea value={block.feedback} maxLength={LIMITS.feedback} onChange={(event) => update({ feedback: event.target.value })} disabled={disabled} />
            </Field>
        </div>
    );
}

function ImageSettings({ block, update, packageId, check, disabled }) {
    const toast = useToast();
    const input = useRef(null);
    const [state, setState] = useState({ pending: false, error: null });
    const pick = async (file) => {
        if (input.current) input.current.value = '';
        if (!file) return;
        if (!IMAGE_TYPES.includes(String(file.type).toLowerCase())) return setState({ pending: false, error: lp.imageWrongType });
        if (file.size > IMAGE_MAX) return setState({ pending: false, error: lp.imageTooLarge });
        setState({ pending: true, error: null });
        const result = await uploadImage(packageId, file);
        if (check(result)) return setState({ pending: false, error: null });
        const ref = result.data?.imageRef;
        if (!result.ok || !IMAGE_REF.test(String(ref || ''))) {
            const message = result.error?.message || lp.failed;
            toast.error(message);
            return setState({ pending: false, error: message });
        }
        update({ ref, localUrl: typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null });
        setState({ pending: false, error: null });
    };
    return (
        <div className="flex flex-col gap-4">
            <div className="flex flex-col items-start gap-2">
                <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(event) => pick(event.target.files?.[0])} />
                <Button variant="secondary" leadingIcon={Upload} loading={state.pending} disabled={disabled} onClick={() => input.current?.click()}>
                    {block.ref ? lp.imageReplace : lp.imageUpload}
                </Button>
                <p className="m-0 text-caption text-ink-3">{lp.imageLimit}</p>
                <FieldError>{state.error}</FieldError>
            </div>
            <Field label={lp.imageCaption}>
                <Input value={block.caption} maxLength={300} onChange={(event) => update({ caption: event.target.value })} disabled={disabled} />
            </Field>
        </div>
    );
}

function EditorSkeleton() {
    return (
        <div aria-hidden="true" className="grid gap-4 rounded-card border border-line bg-surface p-4 xl:grid-cols-[220px_minmax(0,1fr)_300px]">
            <div className="flex flex-col gap-3">
                {[0, 1, 2, 3].map((i) => <Skeleton key={i} width="90%" height={20} />)}
            </div>
            <Skeleton width="100%" height={360} />
            <Skeleton width="100%" height={240} />
        </div>
    );
}

/**
 * P2.1–P2.4 (Figma 342:28484, 342:28947, 342:29455, 342:29885) and the
 * publish / leave dialogs P3.1 and P3.3. Pages are edited as blocks and saved
 * as the API's Markdown + quiz pages (see blocks.js).
 *
 * Draft vs published (Phase 6 gap 5): editing a published package edits its
 * draft; learners keep the published copy until it is published again. The
 * header then shows "แก้ไขหลังเผยแพร่ — ผู้เรียนยังเห็นฉบับเดิม" and the
 * publish action reads "เผยแพร่การแก้ไข". "ยกเลิกการเผยแพร่" sends the package
 * back to draft; while an active course section uses it, P3.5 lists them.
 */
export default function PackageEditor({ user, editId }) {
    const session = useSessionGuard();
    const { check } = session;
    const [load, setLoad] = useState({ status: 'loading', pkg: null, error: null });
    const [courses, setCourses] = useState([]);

    const fetchOne = useCallback(() => {
        getPackage(editId).then((result) => {
            if (check(result)) return setLoad({ status: 'error', pkg: null, error: null });
            if (result.ok && result.data?.package) return setLoad({ status: 'ready', pkg: result.data.package, error: null });
            if (result.status === 404 || result.error?.code === 'LESSON_PACKAGE_FORBIDDEN') return setLoad({ status: 'notFound', pkg: null, error: null });
            return setLoad({ status: 'error', pkg: null, error: result.error?.message || null });
        });
    }, [editId, check]);

    useEffect(() => {
        fetchOne();
        listCourses().then((result) => {
            if (result.ok && Array.isArray(result.data?.courses)) setCourses(result.data.courses.map((c) => ({ value: String(c.id), label: String(c.title || `#${c.id}`) })));
        });
    }, [fetchOne]);

    const breadcrumb = <Breadcrumb items={[{ label: lp.pageTitle, href: ROUTES.list }]} />;
    if (load.status !== 'ready') {
        let body = <EditorSkeleton />;
        if (load.status === 'notFound') {
            body = (
                <div className="flex flex-col items-start gap-4 rounded-card border border-line bg-surface p-6 shadow-elev-xs">
                    <p className="m-0 text-body text-ink">{lp.notFound}</p>
                    <Link href={ROUTES.list} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                        {lp.backToList}
                    </Link>
                </div>
            );
        } else if (load.status === 'error') {
            body = (
                <div className="rounded-card border border-line bg-surface">
                    <ErrorState title={lp.loadOneError} message={load.error} retryLabel={lp.retry} onRetry={() => { setLoad({ status: 'loading', pkg: null, error: null }); fetchOne(); }} />
                </div>
            );
        }
        return (
            <AdminShell user={user} activeHref={ROUTES.list} breadcrumb={breadcrumb} title={lp.pageTitle}>
                {body}
                {session.dialog}
            </AdminShell>
        );
    }
    return <Editor key={load.pkg.id} user={user} pkg={load.pkg} courses={courses} check={check} breadcrumb={breadcrumb} sessionDialog={session.dialog} />;
}

function Editor({ user, pkg, courses, check, breadcrumb, sessionDialog }) {
    const router = useRouter();
    const toast = useToast();
    const packageId = Number(pkg.id);
    const initialPages = useMemo(() => (pkg.pages || []).map((page) => pageFromApi(page, packageId)), [pkg, packageId]);
    const [pages, setPages] = useState(initialPages);
    const [saved, setSaved] = useState(() => ({
        order: initialPages.map((p) => p.id),
        sigs: Object.fromEntries(initialPages.map((p) => [p.id, pageSignature(p, packageId)])),
    }));
    const [meta, setMeta] = useState({ title: pkg.title, courseId: String(pkg.courseId), status: pkg.status, editedAfterPublish: pkg.status === 'published' && pkg.editedAfterPublish === true });
    const usage = useMemo(() => (Array.isArray(pkg.usage) ? pkg.usage : []), [pkg]);
    const [unpublish, setUnpublish] = useState(null); // 'confirm' | { usage } (P3.5)
    const [unpublishing, setUnpublishing] = useState(false);
    const [activeKey, setActiveKey] = useState(initialPages[0]?.key || null);
    const [selected, setSelected] = useState(null);
    const [tab, setTab] = useState('page');
    const [errors, setErrors] = useState({});
    const [pending, setPending] = useState(false);
    const [preview, setPreview] = useState(false);
    const [publishing, setPublishing] = useState(false);
    const [confirmPage, setConfirmPage] = useState(null);

    const active = pages.find((p) => p.key === activeKey) || pages[0] || null;
    const activeIndex = active ? pages.indexOf(active) : -1;
    const block = active?.blocks.find((b) => b.key === selected) || null;

    const dirtyNumbers = pages.map((p, i) => (!p.id || saved.sigs[p.id] !== pageSignature(p, packageId) ? i + 1 : null)).filter(Boolean);
    const removed = saved.order.filter((id) => !pages.some((p) => p.id === id));
    const orderChanged = pages.filter((p) => p.id).map((p) => p.id).join(',') !== saved.order.filter((id) => !removed.includes(id)).join(',');
    const dirty = dirtyNumbers.length > 0 || removed.length > 0 || orderChanged;

    const updatePageAt = (key, change) => setPages((prev) => prev.map((p) => (p.key === key ? { ...p, ...change(p) } : p)));
    const updateBlock = (blockKey, patch) => {
        if (!active) return;
        updatePageAt(active.key, (p) => ({ blocks: p.blocks.map((b) => (b.key === blockKey ? { ...b, ...patch } : b)) }));
        if (errors[blockKey]) setErrors((prev) => ({ ...prev, [blockKey]: undefined }));
    };

    const addPage = () => {
        const page = newPage(lp.newPageTitle);
        setPages((prev) => [...prev, page]);
        setActiveKey(page.key);
        setSelected(null);
        setTab('page');
    };
    const addBlock = (kind, style) => {
        if (!active) return;
        const blockNew = kind === 'text' ? textBlock(style) : kind === 'image' ? imageBlock() : quizBlock('single', lp);
        updatePageAt(active.key, (p) => ({ blocks: [...p.blocks, blockNew] }));
        setSelected(blockNew.key);
        setTab('block');
    };
    const moveBlock = (key, delta) => updatePageAt(active.key, (p) => {
        const from = p.blocks.findIndex((b) => b.key === key);
        return { blocks: moveItem(p.blocks, from, from + delta) };
    });
    const duplicateBlock = (key) => updatePageAt(active.key, (p) => {
        const from = p.blocks.findIndex((b) => b.key === key);
        const source = p.blocks[from];
        const options = source.options?.map((o) => ({ ...o, key: newKey('o') }));
        const copy = { ...source, key: newKey('b'), ...(source.kind === 'quiz' ? { qid: null } : {}), ...(options ? { options, correct: source.correct.map((k) => options[source.options.findIndex((o) => o.key === k)]?.key).filter(Boolean) } : {}) };
        const blocks = [...p.blocks];
        blocks.splice(from + 1, 0, copy);
        return { blocks };
    });
    const removeBlock = (key) => {
        updatePageAt(active.key, (p) => ({ blocks: p.blocks.filter((b) => b.key !== key) }));
        setSelected(null);
        setTab('page');
    };
    const movePage = (delta) => setPages((prev) => moveItem(prev, activeIndex, activeIndex + delta));
    const removePage = () => {
        const index = activeIndex;
        setPages((prev) => prev.filter((p) => p.key !== active.key));
        setActiveKey(pages[index + 1]?.key || pages[index - 1]?.key || null);
        setSelected(null);
        setConfirmPage(null);
    };

    /** Saves every changed page; resolves to the API pages (in order) or null. */
    async function saveAll() {
        const found = validatePages(pages, lp);
        setErrors(found);
        const badPage = pages.find((p) => found[p.key] || p.blocks.some((b) => found[b.key]));
        if (badPage) {
            toast.error(lp.fixErrors);
            setActiveKey(badPage.key);
            const badBlock = badPage.blocks.find((b) => found[b.key]);
            setSelected(badBlock?.key || null);
            setTab(badBlock ? 'block' : 'page');
            return null;
        }
        setPending(true);
        try {
            let order = saved.order.slice();
            const sigs = { ...saved.sigs };
            for (const id of removed) {
                const result = await deletePage(packageId, id);
                if (check(result)) return null;
                if (!result.ok && result.status !== 404) {
                    toast.error(result.error?.message || lp.failed);
                    return null;
                }
                order = order.filter((x) => x !== id);
                delete sigs[id];
            }
            const ids = new Map();
            // Saved ids per page key: { id, qids: { blockKey: questionId } }.
            const savedIds = new Map();
            const missingIds = [];
            for (const page of pages) {
                const body = pageToApi(page, packageId);
                const sig = JSON.stringify(body);
                if (page.id && sigs[page.id] === sig) continue;
                const result = page.id ? await updatePage(packageId, page.id, body) : await createPage(packageId, body);
                if (check(result)) return null;
                if (!result.ok) {
                    toast.error(result.error?.message || lp.failed);
                    setActiveKey(page.key);
                    return null;
                }
                const id = Number(result.data?.page?.id);
                if (!page.id) {
                    ids.set(page.key, id);
                    order.push(id);
                }
                // The PATCH answers with questionIds in body order; the POST does not
                // (backend gap), so new pages with questions are read back below.
                const keys = quizKeys(page);
                const returned = result.data?.page?.questionIds;
                const qids = Array.isArray(returned) ? questionIdsByKey(keys, returned) : {};
                if (keys.length && !Object.keys(qids).length) missingIds.push({ key: page.key, id, keys });
                savedIds.set(page.key, { id, qids });
            }
            if (missingIds.length) {
                const fresh = await getPackage(packageId);
                if (check(fresh)) return null;
                const freshPages = Array.isArray(fresh.data?.package?.pages) ? fresh.data.package.pages : [];
                for (const miss of missingIds) {
                    const row = freshPages.find((p) => Number(p.id) === miss.id);
                    const questionIds = (Array.isArray(row?.questions) ? row.questions : []).map((q) => q.id);
                    savedIds.set(miss.key, { id: miss.id, qids: questionIdsByKey(miss.keys, questionIds) });
                }
            }
            // Signatures include the question ids, so take them from the pages with ids applied.
            const withIds = pages.map((p) => (savedIds.has(p.key) ? applySavedIds(p, savedIds.get(p.key)) : p));
            for (const page of withIds) if (savedIds.has(page.key)) sigs[page.id] = pageSignature(page, packageId);
            const finalOrder = pages.map((p) => p.id || ids.get(p.key));
            if (finalOrder.join(',') !== order.join(',')) {
                const result = await reorderPages(packageId, finalOrder);
                if (check(result)) return null;
                if (!result.ok) {
                    toast.error(result.error?.message || lp.failed);
                    return null;
                }
            }
            setPages((prev) => prev.map((p) => (savedIds.has(p.key) ? applySavedIds(p, savedIds.get(p.key)) : p)));
            setSaved({ order: finalOrder, sigs });
            // Any saved change to a published package is a draft learners do not see yet.
            if (meta.status === 'published' && (savedIds.size || removed.length || finalOrder.join(',') !== saved.order.join(','))) {
                setMeta((prev) => ({ ...prev, editedAfterPublish: true }));
            }
            return withIds.map((p) => pageToApi(p, packageId));
        } finally {
            setPending(false);
        }
    }

    const saveDraft = async () => {
        if (await saveAll()) toast.success(lp.saved);
    };

    const published = meta.status === 'published';
    const edited = published && meta.editedAfterPublish;
    const questions = pages.reduce((n, p) => n + p.blocks.filter((b) => b.kind === 'quiz').length, 0);
    const pageError = active ? errors[active.key] : null;

    // An active section that uses the package blocks the unpublish: show P3.5 without asking the API.
    const askUnpublish = () => setUnpublish(usage.some((row) => row.active) ? { usage } : 'confirm');
    async function runUnpublish() {
        setUnpublishing(true);
        try {
            const result = await unpublishPackage(packageId);
            if (check(result)) return setUnpublish(null);
            if (result.status === 409 && result.error?.code === 'PACKAGE_IN_USE') return setUnpublish({ usage: Array.isArray(result.data?.error?.usage) ? result.data.error.usage : [] });
            if (!result.ok && result.error?.code !== 'PACKAGE_NOT_PUBLISHED') {
                toast.error(result.error?.message || lp.failed);
                return setUnpublish(null);
            }
            setMeta((prev) => ({ ...prev, status: 'draft', editedAfterPublish: false }));
            toast.success(lp.unpublished);
            return setUnpublish(null);
        } finally {
            setUnpublishing(false);
        }
    }

    let statusPill = <StatusPill tone="neutral">{lp.statusDraft}</StatusPill>;
    if (edited) statusPill = <StatusPill tone="warning">{lp.editedAfterPublish}</StatusPill>;
    else if (published) statusPill = <StatusPill tone="success">{lp.statusPublished}</StatusPill>;

    const actions = (
        <>
            {statusPill}
            {dirty ? <StatusPill tone="warning">{lp.unsaved}</StatusPill> : <StatusPill tone="success" icon={CircleCheck}>{lp.savedState}</StatusPill>}
            <Button variant="secondary" leadingIcon={Eye} onClick={() => setPreview(true)} disabled={!pages.length}>
                {lp.preview}
            </Button>
            <Button variant="secondary" leadingIcon={FileCheck} onClick={saveDraft} loading={pending && !publishing} disabled={pending || !dirty}>
                {lp.saveDraft}
            </Button>
            {published ? (
                <Button variant="secondary" leadingIcon={Undo2} onClick={askUnpublish} disabled={pending || unpublishing}>
                    {lp.menuUnpublish}
                </Button>
            ) : null}
            <Button leadingIcon={Upload} onClick={() => setPublishing(true)} disabled={pending}>
                {edited ? lp.republish : lp.publish}
            </Button>
        </>
    );

    const addMenu = [
        { label: lp.blockHeading, icon: Heading, onSelect: () => addBlock('text', 'heading') },
        { label: lp.blockText, icon: Type, onSelect: () => addBlock('text', 'paragraph') },
        { label: lp.blockImage, icon: ImageIcon, onSelect: () => addBlock('image') },
        { label: lp.blockVideo, icon: Video, disabled: true, reason: lp.videoUnsupported, onSelect: () => {} },
        { label: lp.blockQuiz, icon: CircleHelp, onSelect: () => addBlock('quiz') },
    ];

    if (preview) {
        return <PackagePreview packageId={packageId} title={meta.title} pages={pages.map((p) => pageToApi(p, packageId))} startIndex={Math.max(0, activeIndex)} onClose={() => setPreview(false)} />;
    }

    return (
        <AdminShell user={user} activeHref={ROUTES.list} breadcrumb={breadcrumb} title={meta.title} actions={actions}>
            <div className="grid min-w-0 overflow-hidden rounded-card border border-line bg-surface shadow-elev-xs xl:min-h-[640px] xl:grid-cols-[220px_minmax(0,1fr)_300px]">
                {/* Pages */}
                <nav aria-label={lp.pageList} className="flex min-w-0 flex-col border-line max-xl:border-b xl:border-r">
                    <div className="flex items-center justify-between px-4 pb-2 pt-4">
                        <h2 className="m-0 text-body font-semibold text-ink">{lp.pagesHeading(pages.length)}</h2>
                        <Button variant="ghost" size="sm" icon={Plus} aria-label={lp.addPage} onClick={addPage} />
                    </div>
                    <ol className="m-0 flex max-h-[420px] flex-1 list-none flex-col gap-0.5 overflow-y-auto px-2 xl:max-h-none">
                        {pages.map((page, i) => {
                            const current = page.key === active?.key;
                            const hasQuiz = page.blocks.some((b) => b.kind === 'quiz');
                            const bad = errors[page.key] || page.blocks.some((b) => errors[b.key]);
                            return (
                                <li key={page.key}>
                                    <button
                                        type="button"
                                        aria-current={current ? 'page' : undefined}
                                        onClick={() => {
                                            setActiveKey(page.key);
                                            setSelected(null);
                                            setTab('page');
                                        }}
                                        className={cx(
                                            'flex w-full items-center gap-2.5 rounded-control-sm px-2.5 py-2 text-left text-body-sm',
                                            colorTransition,
                                            focusRing,
                                            current ? 'bg-brand-soft font-medium text-brand-strong' : 'text-ink ui-hover:bg-hover',
                                        )}
                                    >
                                        <span className="w-5 shrink-0 text-right tabular-nums text-ink-3">{i + 1}</span>
                                        <span className="min-w-0 flex-1 truncate">{page.title || lp.newPageTitle}</span>
                                        {bad ? <TriangleAlert aria-hidden="true" size={16} className="shrink-0 text-danger" /> : null}
                                        {hasQuiz ? <CircleHelp aria-label={lp.pageQuiz} size={16} className="shrink-0 text-ink-3" /> : null}
                                    </button>
                                </li>
                            );
                        })}
                    </ol>
                    <div className="p-3">
                        <Button variant="secondary" block leadingIcon={Plus} onClick={addPage}>
                            {lp.addPage}
                        </Button>
                    </div>
                </nav>

                {/* Canvas */}
                <div className="min-w-0 bg-canvas p-6 max-sm:p-3">
                    {active ? (
                        <div className="mx-auto flex max-w-[640px] flex-col gap-4 rounded-card border border-line bg-surface p-8 max-sm:p-4">
                            <AutoText
                                aria-label={lp.pageName}
                                value={active.title}
                                maxLength={LIMITS.pageTitle}
                                onChange={(value) => updatePageAt(active.key, () => ({ title: value.replace(/[\r\n]+/g, ' ') }))}
                                onFocus={() => {
                                    setSelected(null);
                                    setTab('page');
                                }}
                                className="text-h2 font-semibold"
                            />
                            {active.blocks.length === 0 ? (
                                <div className="flex flex-col items-center gap-3 rounded-panel border border-dashed border-line-input px-4 py-16 text-center">
                                    <p className="m-0 text-body text-ink-2">{lp.emptyPage}</p>
                                    <Menu buttonLabel={lp.addBlock} buttonVariant="primary" icon={Plus} items={addMenu} align="start" />
                                </div>
                            ) : (
                                <>
                                    {active.blocks.map((b, i) => {
                                        const isSelected = b.key === selected;
                                        return (
                                            <div
                                                key={b.key}
                                                onFocusCapture={() => {
                                                    setSelected(b.key);
                                                    setTab('block');
                                                }}
                                                onClick={() => {
                                                    setSelected(b.key);
                                                    setTab('block');
                                                }}
                                                className={cx('relative rounded-control border p-3', colorTransition, isSelected ? 'border-brand ring-1 ring-brand' : errors[b.key] ? 'border-danger-line' : 'border-transparent ui-hover:border-line')}
                                            >
                                                {b.kind !== 'text' ? (
                                                    <button type="button" className="sr-only" onClick={() => setSelected(b.key)}>
                                                        {lp.selectBlock(i + 1)}
                                                    </button>
                                                ) : null}
                                                {isSelected ? (
                                                    <div role="toolbar" aria-label={lp.blockToolbar} className="absolute -top-4 right-3 z-10 flex items-center gap-0.5 rounded-control-sm border border-line bg-surface p-0.5 shadow-elev-sm">
                                                        <Button variant="ghost" size="sm" icon={ArrowUp} aria-label={lp.moveBlockUp} disabled={i === 0} onClick={() => moveBlock(b.key, -1)} />
                                                        <Button variant="ghost" size="sm" icon={ArrowDown} aria-label={lp.moveBlockDown} disabled={i === active.blocks.length - 1} onClick={() => moveBlock(b.key, 1)} />
                                                        <Button variant="ghost" size="sm" icon={Copy} aria-label={lp.duplicateBlock} onClick={() => duplicateBlock(b.key)} />
                                                        <Button variant="ghost" size="sm" icon={Trash2} aria-label={lp.deleteBlock} onClick={() => removeBlock(b.key)} />
                                                    </div>
                                                ) : null}
                                                <BlockView block={b} packageId={packageId} error={errors[b.key]} onText={(text) => updateBlock(b.key, { text })} />
                                            </div>
                                        );
                                    })}
                                    <div className="flex justify-center rounded-control border border-dashed border-line-input p-2">
                                        <Menu buttonLabel={lp.addBlock} buttonVariant="ghost" icon={Plus} items={addMenu} align="start" />
                                    </div>
                                </>
                            )}
                        </div>
                    ) : (
                        <div className="flex flex-col items-center gap-3 py-16 text-center">
                            <p className="m-0 text-body text-ink-2">{lp.emptyPage}</p>
                            <Button leadingIcon={Plus} onClick={addPage}>{lp.addPage}</Button>
                        </div>
                    )}
                </div>

                {/* Settings */}
                <aside className="min-w-0 border-line p-4 max-xl:border-t xl:border-l">
                    {active ? (
                        <Tabs value={tab} onValueChange={setTab} variant="segment" label={lp.settingsTabs}>
                            <TabList>
                                <Tab value="block">{lp.blockSettings}</Tab>
                                <Tab value="page">{lp.pageSettings}</Tab>
                            </TabList>
                            <TabPanel value="block" className="pt-4">
                                {!block ? (
                                    <p className="m-0 text-body-sm text-ink-3">{lp.noBlockSelected}</p>
                                ) : (
                                    <div className="flex flex-col gap-4">
                                        {block.kind === 'text' ? (
                                            <Segmented label={lp.textStyle} value={block.style} onChange={(style) => updateBlock(block.key, { style })} options={Object.entries(lp.styles).map(([value, label]) => ({ value, label }))} />
                                        ) : null}
                                        {block.kind === 'image' ? <ImageSettings key={block.key} block={block} packageId={packageId} check={check} update={(patch) => updateBlock(block.key, patch)} /> : null}
                                        {block.kind === 'quiz' ? <QuizSettings block={block} error={errors[block.key]} update={(patch) => updateBlock(block.key, patch)} /> : null}
                                        <Button variant="secondary" block leadingIcon={Copy} onClick={() => duplicateBlock(block.key)}>
                                            {lp.duplicateBlock}
                                        </Button>
                                        <Button variant="ghost" block leadingIcon={Trash2} onClick={() => removeBlock(block.key)}>
                                            {lp.deleteBlock}
                                        </Button>
                                    </div>
                                )}
                            </TabPanel>
                            <TabPanel value="page" className="pt-4">
                                <div className="flex flex-col gap-4">
                                    <Field label={lp.pageName} required error={pageError}>
                                        <Input
                                            value={active.title}
                                            maxLength={LIMITS.pageTitle}
                                            onChange={(event) => {
                                                updatePageAt(active.key, () => ({ title: event.target.value }));
                                                if (pageError) setErrors((prev) => ({ ...prev, [active.key]: undefined }));
                                            }}
                                        />
                                    </Field>
                                    <div className="grid grid-cols-2 gap-2">
                                        <Button variant="secondary" leadingIcon={ArrowUp} disabled={activeIndex <= 0} onClick={() => movePage(-1)}>
                                            {lp.movePageUp}
                                        </Button>
                                        <Button variant="secondary" leadingIcon={ArrowDown} disabled={activeIndex >= pages.length - 1} onClick={() => movePage(1)}>
                                            {lp.movePageDown}
                                        </Button>
                                    </div>
                                    <Button variant="ghost" block leadingIcon={Trash2} onClick={() => setConfirmPage(active)}>
                                        {lp.deletePage}
                                    </Button>
                                </div>
                            </TabPanel>
                        </Tabs>
                    ) : null}
                </aside>
            </div>

            <ConfirmDialog
                open={Boolean(confirmPage)}
                tone="danger"
                title={confirmPage ? `${lp.deletePage} “${confirmPage.title || lp.newPageTitle}”?` : ''}
                confirmLabel={lp.deletePage}
                onCancel={() => setConfirmPage(null)}
                onConfirm={removePage}
            />
            <ConfirmDialog
                open={unpublish === 'confirm'}
                size="md"
                icon={Undo2}
                title={lp.unpublishTitle(meta.title)}
                details={[
                    { label: lp.deleteLesson, value: meta.title },
                    { label: lp.unpublishStatus, value: lp.statusDraft },
                ]}
                warning={lp.unpublishWarning}
                confirmLabel={lp.unpublishConfirm}
                loading={unpublishing}
                onCancel={() => setUnpublish(null)}
                onConfirm={runUnpublish}
            />
            <UsageBlocked open={Boolean(unpublish && unpublish !== 'confirm')} mode="unpublish" title={meta.title} usage={unpublish?.usage} onClose={() => setUnpublish(null)} />
            <PublishDialog
                open={publishing}
                republish={edited}
                packageId={packageId}
                meta={meta}
                courses={courses}
                pageCount={pages.length}
                questionCount={questions}
                check={check}
                saveAll={saveAll}
                dirty={dirty}
                localPages={pages.map((p) => pageToApi(p, packageId))}
                onClose={() => setPublishing(false)}
                onPublished={(next) => {
                    setMeta(next);
                    setPublishing(false);
                    toast.success(lp.published);
                    router.push(ROUTES.list);
                }}
            />
            <UnsavedChangesGuard
                when={dirty && !pending}
                title={lp.leaveTitle(Math.max(1, dirtyNumbers.length))}
                details={[
                    { label: lp.leaveLesson, value: meta.title },
                    ...(dirtyNumbers.length ? [{ label: lp.leavePages, value: lp.leavePageList(dirtyNumbers) }] : []),
                ]}
                warning={lp.leaveWarning}
            />
            {sessionDialog}
        </AdminShell>
    );
}
