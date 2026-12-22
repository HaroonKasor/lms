'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CircleCheck, FileText, ImageIcon, Trash2, Upload, X } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, Button, ConfirmDialog, Dropzone, ErrorState, Field, FieldError, Input, Select, Skeleton, StatusPill, Textarea, buttonClasses, useToast } from '@/components/ui';
import MultiSelect from '@/components/admin/common/MultiSelect';
import UnsavedChangesGuard from '@/components/admin/common/UnsavedChangesGuard';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import BookCover from '@/components/books/BookCover';
import { ROUTES, bindCourses, createBook, deleteCover, getBook, listCourses, publishBook, updateBook, uploadBookFiles } from './api';
import {
    COVER_MAX_BYTES,
    LANGUAGES,
    LIMITS,
    PDF_MAX_BYTES,
    bookPayload,
    emptyForm,
    fileExtension,
    fileMetaText,
    formFromBook,
    isCoverFile,
    isPdfFile,
    sameIds,
    sizeText,
    titleFromFile,
    validateForm,
} from './model';
import { eb } from './strings';

const FIELD_ORDER = ['title', 'author', 'language', 'category', 'description'];

function Card({ title, children, className = '' }) {
    return (
        <section className={`flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-6 shadow-elev-xs max-sm:p-4 ${className}`}>
            {title ? <h2 className="m-0 text-h4 text-ink">{title}</h2> : null}
            {children}
        </section>
    );
}

/** The PDF already on the server (Figma E2.4): upload name, size · pages, "อัปโหลดแล้ว", change. */
function ServerFile({ book, onChange, disabled }) {
    return (
        <div className="flex w-full flex-wrap items-center gap-3 rounded-field-multi border border-line bg-surface p-4">
            <span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-control-sm bg-brand-soft text-brand">
                <FileText size={20} />
            </span>
            <span className="flex min-w-0 flex-1 basis-48 flex-col gap-0.5">
                <span className="break-words text-body font-medium text-ink">{book.originalFileName || eb.fileOnServer}</span>
                <span className="text-caption text-ink-2 tabular-nums">{fileMetaText(book, eb.fileMeta(book.pageCount))}</span>
            </span>
            <StatusPill tone="success" icon={CircleCheck}>{eb.fileUploaded}</StatusPill>
            <Button variant="ghost" size="sm" onClick={onChange} disabled={disabled}>
                {eb.fileChange}
            </Button>
        </div>
    );
}

/** Cover preview: the picked image, the uploaded cover, the colour card, or an empty frame. */
function CoverPreview({ file, book, title }) {
    const ref = useCallback(
        (img) => {
            if (!img || !file || typeof URL.createObjectURL !== 'function') return undefined;
            const url = URL.createObjectURL(file);
            img.src = url;
            return () => URL.revokeObjectURL(url);
        },
        [file],
    );
    const frame = 'h-[214px] w-40 shrink-0 overflow-hidden rounded-control';
    if (file) {
        return (
            <span className={`block bg-muted ${frame}`}>
                <img ref={ref} alt="" className="size-full object-cover" />
            </span>
        );
    }
    if (book) {
        return (
            <span className="block w-40 shrink-0">
                <BookCover book={{ ...book, title: title || book.title }} />
            </span>
        );
    }
    return (
        <span aria-hidden="true" className={`flex items-center justify-center border border-dashed border-line-input bg-subtle text-ink-3 ${frame}`}>
            <ImageIcon size={28} strokeWidth={1.5} />
        </span>
    );
}

function EditorSkeleton() {
    return (
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1fr)_360px]" aria-hidden="true">
            <Card>
                <Skeleton width="30%" height={20} />
                <Skeleton width="100%" height={72} />
                <Skeleton width="40%" height={20} />
                <Skeleton width="100%" height={40} />
                <Skeleton width="100%" height={88} />
            </Card>
            <Card>
                <Skeleton width={160} height={214} />
                <Skeleton width="60%" height={40} />
            </Card>
        </div>
    );
}

/**
 * E2.1–E2.4 (Figma 346:31247, 346:31594, 346:31904, 346:31928): add / edit a
 * book on a full page. Save order: details (create the draft first) → files
 * (multipart, with progress) → bound courses → publish when asked. The PDF and
 * cover only ever travel through the upload endpoint.
 */
export default function BookEditor({ user, editId }) {
    const session = useSessionGuard();
    const { check } = session;
    const [load, setLoad] = useState(() => (editId ? { status: 'loading', book: null, error: null } : { status: 'ready', book: null, error: null }));
    const [courses, setCourses] = useState({ status: 'loading', options: [] });

    const fetchBook = useCallback(() => {
        if (!editId) return;
        getBook(editId).then((result) => {
            if (check(result)) {
                setLoad({ status: 'error', book: null, error: null });
                return;
            }
            if (result.ok && result.data?.book) setLoad({ status: 'ready', book: result.data.book, error: null });
            else if (result.status === 404 || result.error?.code === 'BOOK_FORBIDDEN') setLoad({ status: 'notFound', book: null, error: null });
            else setLoad({ status: 'error', book: null, error: result.error?.message || null });
        });
    }, [editId, check]);

    useEffect(() => {
        fetchBook();
        listCourses().then((result) => {
            if (result.ok && Array.isArray(result.data?.courses)) {
                setCourses({ status: 'ready', options: result.data.courses.map((course) => ({ value: String(course.id), label: String(course.title || `#${course.id}`) })) });
            } else setCourses({ status: 'error', options: [] });
        });
    }, [fetchBook]);

    const breadcrumb = <Breadcrumb items={[{ label: eb.pageTitle, href: ROUTES.list }]} />;
    const title = editId ? eb.editTitle : eb.newTitle;

    if (load.status !== 'ready') {
        let body = <EditorSkeleton />;
        if (load.status === 'notFound') {
            body = (
                <div className="flex flex-col items-start gap-4 rounded-card border border-line bg-surface p-6 shadow-elev-xs">
                    <p className="m-0 text-body text-ink">{eb.notFound}</p>
                    <Link href={ROUTES.list} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                        {eb.backToList}
                    </Link>
                </div>
            );
        } else if (load.status === 'error') {
            body = (
                <div className="rounded-card border border-line bg-surface">
                    <ErrorState
                        title={eb.loadBookError}
                        message={load.error}
                        retryLabel={eb.retry}
                        onRetry={() => {
                            setLoad({ status: 'loading', book: null, error: null });
                            fetchBook();
                        }}
                    />
                </div>
            );
        }
        return (
            <AdminShell user={user} activeHref={ROUTES.list} breadcrumb={breadcrumb} title={title}>
                {body}
                {session.dialog}
            </AdminShell>
        );
    }

    return <Editor key={editId || 'new'} user={user} book={load.book} courses={courses} check={check} breadcrumb={breadcrumb} title={title} sessionDialog={session.dialog} />;
}

function Editor({ user, book, courses, check, breadcrumb, title, sessionDialog }) {
    const router = useRouter();
    const toast = useToast();
    const initial = useMemo(() => (book ? formFromBook(book) : emptyForm()), [book]);
    const [form, setForm] = useState(initial);
    const [errors, setErrors] = useState({});
    const [pdf, setPdf] = useState({ file: null, error: null });
    const [replacing, setReplacing] = useState(false);
    const [cover, setCover] = useState({ file: null, error: null });
    const [progress, setProgress] = useState(null);
    const [pending, setPending] = useState(null); // 'draft' | 'publish' | 'save'
    const [done, setDone] = useState(false);
    const [serverCover, setServerCover] = useState(book?.coverUrl || null);
    const [coverDialog, setCoverDialog] = useState(false);
    const idRef = useRef(book?.id ?? null);
    const abortRef = useRef(null);
    const coverInput = useRef(null);
    const fieldRefs = useRef({});

    const published = book?.status === 'published';
    const hasPdf = Boolean(book?.hasPdf) || Boolean(pdf.file && !pdf.error);
    const detailsDirty = JSON.stringify(bookPayload(form)) !== JSON.stringify(bookPayload(initial));
    const coursesDirty = !sameIds(form.courseIds, initial.courseIds);
    const dirty = detailsDirty || coursesDirty || Boolean(pdf.file) || Boolean(cover.file);
    const busy = Boolean(pending);

    const set = (key) => (value) => {
        setForm((prev) => ({ ...prev, [key]: value }));
        if (errors[key]) setErrors((prev) => ({ ...prev, [key]: undefined }));
    };

    const pickPdf = (file) => {
        if (!file) {
            setPdf({ file: null, error: null });
            return;
        }
        let error = null;
        if (!isPdfFile(file)) error = eb.fileWrongType(fileExtension(file.name) || file.name);
        else if (file.size > PDF_MAX_BYTES) error = eb.fileTooLarge(sizeText(file.size), sizeText(PDF_MAX_BYTES));
        setPdf({ file, error });
        setProgress(null);
        if (!error && !form.title.trim()) set('title')(titleFromFile(file.name));
    };

    const pickCover = (file) => {
        if (coverInput.current) coverInput.current.value = '';
        if (!file) return;
        if (!isCoverFile(file)) setCover({ file: null, error: eb.coverWrongType });
        else if (file.size > COVER_MAX_BYTES) setCover({ file: null, error: eb.coverTooLarge });
        else setCover({ file, error: null });
    };

    const fail = (result, fallback = eb.failed) => {
        if (check(result)) return true;
        if (result.ok) return false;
        toast.error(result.error?.message || fallback);
        return true;
    };

    // E2.4 "ลบภาพปก": removes the uploaded cover now (DELETE …/cover); the colour card shows instead.
    async function removeServerCover() {
        const result = await deleteCover(book.id);
        setCoverDialog(false);
        if (check(result)) return;
        if (!result.ok && result.error?.code !== 'COVER_NOT_FOUND') {
            toast.error(result.error?.message || eb.failed);
            return;
        }
        setServerCover(null);
        if (result.ok) toast.success(eb.coverDeleted);
        else toast.error(result.error.message);
    }

    async function save(mode) {
        if (busy) return;
        const found = validateForm(form, eb);
        setErrors(found);
        const firstBad = FIELD_ORDER.find((key) => found[key]);
        if (firstBad || pdf.error) {
            toast.error(eb.fixErrors);
            fieldRefs.current[firstBad]?.focus();
            return;
        }
        setPending(mode);
        try {
            let id = idRef.current;
            if (!id) {
                const created = await createBook(bookPayload(form));
                if (fail(created)) return;
                id = Number(created.data?.book?.id);
                idRef.current = id;
            } else if (detailsDirty) {
                const updated = await updateBook(id, bookPayload(form));
                if (fail(updated)) return;
            }
            if (pdf.file || cover.file) {
                setProgress(0);
                abortRef.current = new AbortController();
                const uploaded = await uploadBookFiles(id, { pdf: pdf.file, cover: cover.file }, { onProgress: setProgress, signal: abortRef.current.signal });
                abortRef.current = null;
                if (!uploaded.ok) {
                    setProgress(null);
                    if (check(uploaded) || uploaded.error?.code === 'ABORTED') return;
                    const message = uploaded.error?.message || eb.uploadFailed;
                    if (pdf.file) setPdf((prev) => ({ ...prev, error: message }));
                    else setCover((prev) => ({ ...prev, error: message }));
                    toast.error(message);
                    return;
                }
            }
            if (coursesDirty || (!book && form.courseIds.length)) {
                const bound = await bindCourses(id, form.courseIds.map(Number));
                if (fail(bound)) return;
            }
            if (mode === 'publish') {
                const result = await publishBook(id);
                if (fail(result, eb.pdfRequired)) {
                    if (!book) router.replace(ROUTES.edit(id));
                    return;
                }
                toast.success(eb.published);
            } else {
                toast.success(eb.saved);
            }
            setDone(true);
            router.push(ROUTES.list);
        } finally {
            setPending(null);
        }
    }

    const showServerFile = Boolean(book?.hasPdf) && !pdf.file && !replacing;
    const courseValue = form.courseIds.map(String);

    const actions = (
        <>
            <Link href={ROUTES.list} className={buttonClasses({ variant: 'secondary' })}>
                {eb.cancel}
            </Link>
            {published ? (
                <Button onClick={() => save('save')} loading={pending === 'save'} disabled={busy || !dirty}>
                    {eb.save}
                </Button>
            ) : (
                <>
                    <Button variant="secondary" onClick={() => save('draft')} loading={pending === 'draft'} disabled={busy || (Boolean(book) && !dirty)}>
                        {eb.saveDraft}
                    </Button>
                    <Button leadingIcon={Upload} onClick={() => save('publish')} loading={pending === 'publish'} disabled={busy || !hasPdf}>
                        {eb.publish}
                    </Button>
                </>
            )}
        </>
    );

    return (
        <AdminShell user={user} activeHref={ROUTES.list} breadcrumb={breadcrumb} title={title} actions={actions}>
            <UnsavedChangesGuard when={dirty && !done && !busy} />
            <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_360px]">
                <Card>
                    <div className="flex flex-col gap-4">
                        <h2 className="m-0 text-h4 text-ink">{eb.fileCard}</h2>
                        {showServerFile ? (
                            <ServerFile book={book} disabled={busy} onChange={() => setReplacing(true)} />
                        ) : (
                            <Dropzone
                                label={eb.fileLabel}
                                labelHidden
                                file={pdf.file}
                                onFileChange={pickPdf}
                                progress={progress === null ? undefined : progress}
                                error={pdf.error}
                                onCancel={() => abortRef.current?.abort()}
                                disabled={busy && progress === null}
                            />
                        )}
                    </div>

                    <div className="flex flex-col gap-4">
                        <h2 className="m-0 text-h4 text-ink">{eb.detailsCard}</h2>
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <Field label={eb.title} required error={errors.title}>
                                <Input
                                    ref={(el) => { fieldRefs.current.title = el; }}
                                    value={form.title}
                                    maxLength={LIMITS.title}
                                    placeholder={eb.titlePlaceholder}
                                    onChange={(event) => set('title')(event.target.value)}
                                    disabled={busy}
                                />
                            </Field>
                            <Field label={eb.author} required error={errors.author}>
                                <Input
                                    ref={(el) => { fieldRefs.current.author = el; }}
                                    value={form.author}
                                    maxLength={LIMITS.author}
                                    onChange={(event) => set('author')(event.target.value)}
                                    disabled={busy}
                                />
                            </Field>
                            <Field label={eb.language} required error={errors.language}>
                                <Select
                                    ref={(el) => { fieldRefs.current.language = el; }}
                                    options={LANGUAGES.map((value) => ({ value, label: eb.languages[value] }))}
                                    value={form.language}
                                    placeholder={eb.languagePlaceholder}
                                    onChange={set('language')}
                                    disabled={busy}
                                />
                            </Field>
                            <Field label={eb.category} error={errors.category}>
                                <Input
                                    ref={(el) => { fieldRefs.current.category = el; }}
                                    value={form.category}
                                    maxLength={LIMITS.category}
                                    onChange={(event) => set('category')(event.target.value)}
                                    disabled={busy}
                                />
                            </Field>
                            <Field label={eb.pageCount}>
                                <Input value={book?.hasPdf ? String(book.pageCount) : '—'} readOnly disabled />
                            </Field>
                            <Field label={eb.description} error={errors.description} className="sm:col-span-2">
                                <Textarea
                                    ref={(el) => { fieldRefs.current.description = el; }}
                                    value={form.description}
                                    maxLength={LIMITS.description}
                                    onChange={(event) => set('description')(event.target.value)}
                                    disabled={busy}
                                />
                            </Field>
                        </div>
                    </div>
                </Card>

                <Card>
                    <div className="flex flex-col items-start gap-3">
                        <h2 className="m-0 text-h4 text-ink">{eb.coverCard}</h2>
                        <CoverPreview file={cover.file} book={book ? { ...book, coverUrl: serverCover } : null} title={form.title} />
                        <input
                            ref={coverInput}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="sr-only"
                            tabIndex={-1}
                            aria-hidden="true"
                            onChange={(event) => pickCover(event.target.files?.[0])}
                        />
                        <div className="flex flex-wrap items-center gap-2">
                            <Button variant="secondary" leadingIcon={Upload} disabled={busy} onClick={() => coverInput.current?.click()}>
                                {eb.coverUpload}
                            </Button>
                            {cover.file ? (
                                <Button variant="ghost" leadingIcon={X} disabled={busy} onClick={() => setCover({ file: null, error: null })}>
                                    {eb.coverRemove}
                                </Button>
                            ) : null}
                            {!cover.file && serverCover ? (
                                <Button variant="ghost" leadingIcon={Trash2} disabled={busy} onClick={() => setCoverDialog(true)}>
                                    {eb.coverDelete}
                                </Button>
                            ) : null}
                        </div>
                        <p className="m-0 text-caption text-ink-3">{eb.coverLimit}</p>
                        <FieldError>{cover.error}</FieldError>
                    </div>

                    <div className="flex flex-col gap-4">
                        <h2 className="m-0 text-h4 text-ink">{eb.visibilityCard}</h2>
                        <div className="flex flex-col gap-1.5">
                            <span className="text-body-sm font-medium text-ink">{eb.status}</span>
                            <span>
                                {published ? <StatusPill tone="success">{eb.statusPublished}</StatusPill> : <StatusPill tone="neutral">{eb.statusDraft}</StatusPill>}
                            </span>
                        </div>
                        <Field label={eb.audience}>
                            <Select
                                options={Object.entries(eb.audiences).map(([value, label]) => ({ value, label }))}
                                value={form.visibility}
                                onChange={set('visibility')}
                                disabled={busy}
                            />
                        </Field>
                        <Field label={eb.courses} error={courses.status === 'error' ? eb.coursesLoadError : undefined}>
                            <MultiSelect
                                options={courses.options}
                                value={courseValue}
                                placeholder={eb.coursesPlaceholder}
                                onChange={(next) => set('courseIds')(next.map(Number).filter((n) => Number.isSafeInteger(n) && n > 0))}
                                disabled={busy || courses.status !== 'ready'}
                            />
                        </Field>
                    </div>
                </Card>
            </div>
            <ConfirmDialog
                open={coverDialog}
                tone="danger"
                size="md"
                title={eb.coverDeleteTitle(book?.title || form.title)}
                details={[{ label: eb.coverDeleteBook, value: book?.title || form.title }]}
                warning={eb.coverDeleteWarning}
                warningTone="danger"
                confirmLabel={eb.coverDelete}
                onCancel={() => setCoverDialog(false)}
                onConfirm={removeServerCover}
            />
            {sessionDialog}
        </AdminShell>
    );
}
