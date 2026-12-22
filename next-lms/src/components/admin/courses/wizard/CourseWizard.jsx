'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowLeft, ArrowRight } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, Button, ErrorState, Skeleton, Stepper, buttonClasses, useToast } from '@/components/ui';
import { ActionBar } from '@/components/admin/common/FormCard';
import UnsavedChangesGuard from '@/components/admin/common/UnsavedChangesGuard';
import {
    ROUNDS_READY,
    ROUTES,
    bindCertificateTemplate,
    bindQuestionnaire,
    createDraft,
    getCourse,
    getQuestionBank,
    listCategories,
    listCertificateTemplates,
    listExamSets,
    listCourses,
    listMediaCourses,
    listQuestionBanks,
    listQuestionnaires,
    updateCourse,
    uploadCover,
} from '../api';
import {
    basicsPayload,
    coursePayload,
    emptyForm,
    errorsToast,
    fieldErrorFromApi,
    formFromCourse,
    locate,
    validateBasics,
    validateDetails,
} from '../form';
import { courseStatus } from '../rows';
import { c } from '../strings';
import { focusField, sectionId } from './fields';
import PublishChecklist from './PublishChecklist';
import StepBasics, { COVER_ACCEPT, COVER_MAX, useObjectUrl } from './StepBasics';
import StepDetails from './StepDetails';

const FIELD_ORDER = [
    'type', 'mediaCourseId', 'examCategoryKey', 'courseCode', 'categoryId', 'title', 'titleEn', 'coverImage',
    'description', 'instructorIds', 'prerequisiteCourseIds', 'preTest.', 'postTest.', 'questionnaire.', 'registration.',
    'status', 'visibility', 'approval', 'certificate', 'autoApproveCertificate', 'allowPrint',
];
const orderOf = (key) => {
    const index = FIELD_ORDER.findIndex((entry) => (entry.endsWith('.') ? key.startsWith(entry) : key === entry));
    return index === -1 ? FIELD_ORDER.length : index;
};
const firstKey = (errors) => Object.keys(errors).sort((a, b) => orderOf(a) - orderOf(b))[0];

const MAX_BANKS = 30;
const examKey = (bankTitle, categoryName) => `${bankTitle} / ${categoryName}`.slice(0, 100);
const loading = { status: 'loading', data: null };

/** form path → the error key it clears ("publishing.status" → "status"). */
function errorKeyFor(path) {
    if (path.startsWith('publishing.')) return path.slice('publishing.'.length);
    if (path === 'registration.from' || path === 'registration.to' || path === 'registration.anytime') return 'registration.range';
    if (path === 'registration.unlimitedLearners') return 'registration.maxLearners';
    return path;
}

function setPath(obj, path, value) {
    const [head, ...rest] = path.split('.');
    if (rest.length === 0) return { ...obj, [head]: value };
    return { ...obj, [head]: setPath(obj[head] || {}, rest.join('.'), value) };
}

/** apiFetch already writes Thai for 401 / 403 / 404 / 429 / 5xx / network; coded 4xx bodies are English. */
function thaiMessage(error) {
    if (!error) return c.saveFailed;
    if (error.code === 'COURSE_FORBIDDEN') return c.courseForbidden;
    if (error.code === 'COURSE_NOT_FOUND') return c.courseNotFound;
    if (error.code === 'COURSE_NOT_DRAFT') return c.draftActiveReason;
    const generic = ['UNAUTHORIZED', 'FORBIDDEN', 'NOT_FOUND', 'INTERNAL_ERROR', 'RATE_LIMITED', 'MAINTENANCE', 'NETWORK_ERROR', 'TOO_LARGE'];
    return generic.includes(error.code) || error.status === 0 || error.status >= 500 ? error.message : c.saveFailed;
}

export default function CourseWizard({ user, editId, step: urlStep, onCreated, instructorOptions = [], instructorOptionsOk = true }) {
    const router = useRouter();
    const toast = useToast();
    const isAdmin = String(user?.role || '').toLowerCase() === 'admin';
    // The course this page opened on. A create session keeps this instance after
    // its first save (the URL gains ?edit=<id>), so it must not reload then.
    const [openedId] = useState(editId || null);

    const [courseId, setCourseId] = useState(editId || null);
    const [course, setCourse] = useState(null);
    const [load, setLoad] = useState({ status: editId ? 'loading' : 'ready', error: null });
    const [form, setForm] = useState(() => {
        const initial = emptyForm();
        // New course: the author is the first instructor when they may teach (an admin or instructor in the list).
        if (!editId && user?.id && instructorOptions.some((o) => o.value === String(user.id))) initial.instructorIds = [String(user.id)];
        return initial;
    });
    const [saved, setSaved] = useState(() => JSON.stringify(form));
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(null);
    const [coverFile, setCoverFile] = useState(null);
    const [uploading, setUploading] = useState(false);
    const previewUrl = useObjectUrl(coverFile);
    const [checklistOpen, setChecklistOpen] = useState(false);
    const [activeSection, setActiveSection] = useState('content');
    const [lookups, setLookups] = useState({
        categories: loading, mediaCourses: loading, banks: loading, questionnaires: loading,
        templates: loading, courses: loading, quizzes: { status: 'ready', data: [] },
    });

    const step = courseId ? urlStep : 1;
    const dirty = JSON.stringify(form) !== saved;
    const isDraftCourse = !course || courseStatus(course) === 'draft';

    // ── Loading ──────────────────────────────────────────────────────────
    const applyCourse = useCallback((res) => {
        if (res.ok && res.data?.course) {
            const next = formFromCourse(res.data.course);
            setCourse(res.data.course);
            setForm(next);
            setSaved(JSON.stringify(next));
            setLoad({ status: 'ready', error: null });
        } else {
            setLoad({ status: 'error', error: res.error });
        }
    }, []);

    const fetchCourse = useCallback(() => (openedId ? getCourse(openedId).then(applyCourse) : Promise.resolve()), [openedId, applyCourse]);

    const loadCourse = useCallback(() => {
        setLoad({ status: 'loading', error: null });
        fetchCourse();
    }, [fetchCourse]);

    useEffect(() => {
        fetchCourse();
    }, [fetchCourse]);

    useEffect(() => {
        if (!instructorOptionsOk) toast.error(c.instructorsLoadFailed);
    }, [instructorOptionsOk, toast]);

    useEffect(() => {
        let cancelled = false;
        const ready = (res, pick) => (res?.ok ? { status: 'ready', data: pick(res.data) } : { status: 'error', data: [] });
        (async () => {
            const [cats, media, banks, questionnaires, templates, courses] = await Promise.all([
                listCategories(),
                listMediaCourses(),
                listQuestionBanks(),
                listQuestionnaires(),
                // Instructors get a read-only list (names); binding stays admin-only.
                listCertificateTemplates(),
                listCourses(),
            ]);
            const bankList = banks.ok && Array.isArray(banks.data?.banks) ? banks.data.banks.slice(0, MAX_BANKS) : [];
            const details = await Promise.all(bankList.map((bank) => getQuestionBank(bank.id)));
            if (cancelled) return;
            setLookups((prev) => ({
                ...prev,
                categories: ready(cats, (d) => (Array.isArray(d) ? d : [])),
                mediaCourses: ready(media, (d) => (Array.isArray(d) ? d : [])),
                banks: banks.ok
                    ? {
                          status: 'ready',
                          data: bankList.map((bank, i) => ({
                              id: bank.id,
                              title: bank.title,
                              categories: (details[i]?.ok ? details[i].data?.categories || [] : []).map((cat) => ({ id: cat.id, name: cat.name, key: examKey(bank.title, cat.name) })),
                          })),
                      }
                    : { status: 'error', data: [] },
                questionnaires: ready(questionnaires, (d) => d?.items || []),
                templates: ready(templates, (d) => d?.items || []),
                courses: ready(courses, (d) => d?.courses || []),
            }));
        })();
        return () => {
            cancelled = true;
        };
    }, [isAdmin]);

    // Exam sets: bank-backed quizzes in the caller's scope (GET /api/admin/question-bank/exam-sets).
    useEffect(() => {
        let cancelled = false;
        (async () => {
            const res = await listExamSets();
            if (!cancelled) setLookups((prev) => ({ ...prev, quizzes: res.ok ? { status: 'ready', data: Array.isArray(res.data?.items) ? res.data.items : [] } : { status: 'error', data: [] } }));
        })();
        return () => {
            cancelled = true;
        };
    }, []);

    const usedMediaIds = useMemo(
        () => new Set((lookups.courses.data || []).filter((row) => String(row.id) !== String(courseId) && row.mediaCourseId).map((row) => String(row.mediaCourseId))),
        [lookups.courses.data, courseId],
    );

    // Keep exam sets the course already points at selectable even when the list cannot show them.
    const quizzes = useMemo(() => {
        const list = [...(lookups.quizzes.data || [])];
        for (const id of [form.preTest.examSetId, form.postTest.examSetId]) {
            if (id && !list.some((quiz) => String(quiz.id) === String(id))) list.push({ id, title: `${c.examSet} #${id}` });
        }
        return { ...lookups.quizzes, data: list };
    }, [lookups.quizzes, form.preTest.examSetId, form.postTest.examSetId]);

    const lockedTypes = useMemo(() => {
        const locked = new Set(['TINCAN']);
        const stored = course?.authoringType;
        if (stored === 'EXAM') ['MEDIA', 'CLASSROOM'].forEach((t) => locked.add(t));
        else if (stored) locked.add('EXAM');
        return locked;
    }, [course?.authoringType]);
    const examLocked = course?.authoringType === 'EXAM' && Boolean(course?.examCategoryKey);

    // ── Editing ──────────────────────────────────────────────────────────
    const update = useCallback((path, value) => {
        setForm((prev) => setPath(prev, path, value));
        const key = errorKeyFor(path);
        setErrors((prev) => {
            if (path.endsWith('.enabled') && value === false) {
                const prefix = path.split('.')[0];
                return Object.fromEntries(Object.entries(prev).filter(([k]) => !k.startsWith(`${prefix}.`)));
            }
            if (!(key in prev)) return prev;
            const next = { ...prev };
            delete next[key];
            return next;
        });
    }, []);

    const goStep = useCallback((next, id = courseId, mode = 'push') => {
        const url = ROUTES.edit(id, next);
        if (mode === 'replace') window.history.replaceState(null, '', url);
        else window.history.pushState(null, '', url);
        window.scrollTo({ top: 0 });
    }, [courseId]);

    const fail = useCallback((errs) => {
        setErrors(errs);
        const key = firstKey(errs);
        toast.error(errorsToast(errs));
        if (!key) return;
        const loc = locate(key);
        if (loc.step !== step && courseId) goStep(loc.step);
        if (loc.section) setActiveSection(loc.section);
        setTimeout(() => focusField(key), 80);
    }, [toast, step, courseId, goStep]);

    const handleApiError = useCallback((res) => {
        const mapped = fieldErrorFromApi(res.error, form);
        if (mapped) {
            fail({ [mapped.key]: mapped.message });
            return;
        }
        toast.error(thaiMessage(res.error));
    }, [form, fail, toast]);

    /** Creates the course on its first save (always as a draft), then patches it. */
    const persist = useCallback(async (payload) => {
        if (!courseId) {
            const res = await createDraft(payload);
            if (res.ok && res.data?.course) {
                const id = String(res.data.course.id);
                onCreated?.(id);
                setCourseId(id);
                setCourse(res.data.course);
            }
            return { res, created: !courseId };
        }
        const res = await updateCourse(courseId, payload);
        if (res.ok && res.data?.course) setCourse(res.data.course);
        return { res, created: false };
    }, [courseId, onCreated]);

    /** Questionnaire and certificate template live on their own endpoints. Returns the parts that failed. */
    const syncBindings = useCallback(async (id, stored) => {
        const failed = [];
        const wantQuestionnaire = form.questionnaire.enabled && form.questionnaire.questionnaireId ? Number(form.questionnaire.questionnaireId) : null;
        const hasQuestionnaire = stored?.questionnaireId ? Number(stored.questionnaireId) : null;
        if (!(form.questionnaire.enabled && !wantQuestionnaire) && wantQuestionnaire !== hasQuestionnaire) {
            const res = await bindQuestionnaire(id, wantQuestionnaire);
            if (!res.ok) failed.push(c.partQuestionnaire);
        }
        if (isAdmin) {
            const issue = form.type !== 'EXAM' && form.publishing.certificate === 'issue';
            const wantTemplate = issue && form.publishing.templateId ? Number(form.publishing.templateId) : null;
            const hasTemplate = stored?.certificateTemplateId ? Number(stored.certificateTemplateId) : null;
            if (wantTemplate !== hasTemplate) {
                const res = await bindCertificateTemplate(id, wantTemplate);
                if (!res.ok) failed.push(c.partTemplate);
            }
        }
        return failed;
    }, [form, isAdmin]);

    const markSaved = (snapshot) => setSaved(JSON.stringify(snapshot));

    async function onSaveDraft() {
        const errs = validateBasics(form);
        if (Object.keys(errs).length) return fail(errs);
        setBusy('draft');
        const snapshot = form;
        const { res, created } = await persist(coursePayload(form, { draft: true }));
        if (!res.ok) {
            setBusy(null);
            return handleApiError(res);
        }
        const id = String(res.data.course.id);
        const failed = await syncBindings(id, res.data.course);
        setBusy(null);
        setErrors({});
        markSaved(snapshot);
        toast.success(c.toastDraftSaved);
        if (failed.length) toast.error(c.partialSave(failed.join(' และ ')));
        if (created) goStep(step, id, 'replace');
        return undefined;
    }

    async function onNext() {
        const errs = validateBasics(form);
        if (Object.keys(errs).length) return fail(errs);
        setBusy('next');
        const snapshot = form;
        // A draft stays a draft; a published course only gets its step-1 fields (a draft save would unpublish it).
        const payload = isDraftCourse ? coursePayload(form, { draft: true }) : basicsPayload(form);
        const { res, created } = await persist(payload);
        setBusy(null);
        if (!res.ok) return handleApiError(res);
        setErrors({});
        markSaved(snapshot);
        goStep(2, String(res.data.course.id), created ? 'replace' : 'push');
        return undefined;
    }

    async function doSave(goingLive) {
        setBusy('save');
        const snapshot = form;
        const { res } = await persist(coursePayload(form));
        if (!res.ok) {
            setBusy(null);
            setChecklistOpen(false);
            return handleApiError(res);
        }
        const id = String(res.data.course.id);
        const failed = await syncBindings(id, res.data.course);
        markSaved(snapshot);
        setChecklistOpen(false);
        toast.success(goingLive ? c.toastPublished : c.toastSaved);
        if (failed.length) toast.error(c.partialSave(failed.join(' และ ')));
        router.push(ROUNDS_READY ? ROUTES.rounds(id) : ROUTES.list);
        return undefined;
    }

    function onSave() {
        const errs = { ...validateBasics(form), ...validateDetails(form) };
        if (Object.keys(errs).length) return fail(errs);
        const goingLive = form.publishing.status === 'active' && courseStatus(course) !== 'active';
        if (goingLive) setChecklistOpen(true);
        else doSave(false);
        return undefined;
    }

    async function onPickCover(file) {
        if (!COVER_ACCEPT.split(',').includes(String(file.type).toLowerCase())) {
            setErrors((prev) => ({ ...prev, coverImage: c.err.coverType }));
            return;
        }
        if (file.size > COVER_MAX) {
            setErrors((prev) => ({ ...prev, coverImage: c.err.coverSize }));
            return;
        }
        setErrors((prev) => {
            const next = { ...prev };
            delete next.coverImage;
            return next;
        });
        setUploading(true);
        setCoverFile(file);
        const res = await uploadCover(file);
        setUploading(false);
        if (!res.ok || !res.data?.coverImagePath) {
            setCoverFile(null);
            const mapped = fieldErrorFromApi(res.error, form);
            setErrors((prev) => ({ ...prev, coverImage: mapped?.message || c.uploadFailed }));
            return;
        }
        update('coverImagePath', res.data.coverImagePath);
    }

    // Highlight the section in view on step 2.
    useEffect(() => {
        if (step !== 2 || load.status !== 'ready' || typeof IntersectionObserver === 'undefined') return undefined;
        const observer = new IntersectionObserver(
            (entries) => {
                const visible = entries.filter((entry) => entry.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top)[0];
                if (visible) setActiveSection(visible.target.id.replace('cw-section-', ''));
            },
            { rootMargin: '-96px 0px -55% 0px' },
        );
        ['content', 'assessment', 'registration', 'publishing'].forEach((section) => {
            const el = document.getElementById(sectionId(section));
            if (el) observer.observe(el);
        });
        return () => observer.disconnect();
    }, [step, load.status]);

    const jumpTo = (section) => {
        setActiveSection(section);
        document.getElementById(sectionId(section))?.scrollIntoView({ block: 'start', behavior: 'smooth' });
    };

    // ── Render ───────────────────────────────────────────────────────────
    const title = openedId ? c.editTitle : c.createTitle;
    const stepErrors = (n) => Object.keys(errors).some((key) => locate(key).step === n);
    const steps = [
        { id: 1, label: c.step1, status: stepErrors(1) ? 'error' : step === 1 ? 'current' : 'done' },
        { id: 2, label: c.step2, status: step === 2 ? (stepErrors(2) ? 'error' : 'current') : 'upcoming' },
    ];

    const shellProps = {
        user,
        activeHref: ROUTES.list,
        title,
        breadcrumb: <Breadcrumb items={[{ label: c.breadcrumb, href: ROUTES.list }]} />,
    };

    if (load.status === 'loading') {
        return (
            <AdminShell {...shellProps}>
                <div aria-busy="true" aria-label={c.loadCourseError} className="flex flex-col gap-5">
                    <Skeleton width={320} height={36} rounded="rounded-pill" />
                    <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(280px,372px)]">
                        <div className="flex flex-col gap-5">
                            <Skeleton height={180} className="w-full" rounded="rounded-card" />
                            <Skeleton height={220} className="w-full" rounded="rounded-card" />
                        </div>
                        <Skeleton height={300} className="w-full" rounded="rounded-card" />
                    </div>
                </div>
            </AdminShell>
        );
    }

    if (load.status === 'error') {
        const code = load.error?.code;
        const message = code === 'COURSE_NOT_FOUND' ? c.courseNotFound : code === 'COURSE_FORBIDDEN' ? c.courseForbidden : load.error?.message;
        const final = code === 'COURSE_NOT_FOUND' || code === 'COURSE_FORBIDDEN';
        return (
            <AdminShell {...shellProps}>
                <div className="rounded-card border border-line bg-surface">
                    <ErrorState title={c.loadCourseError} message={message} onRetry={final ? undefined : loadCourse} />
                    {final ? (
                        <div className="flex justify-center pb-8">
                            <Link href={ROUTES.list} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                                {c.backToList}
                            </Link>
                        </div>
                    ) : null}
                </div>
            </AdminShell>
        );
    }

    const anyBusy = Boolean(busy) || uploading;
    const draftDisabled = anyBusy || !isDraftCourse;
    const draftButton = (
        <Button variant="secondary" onClick={onSaveDraft} loading={busy === 'draft'} disabled={draftDisabled && busy !== 'draft'} title={!isDraftCourse ? c.draftActiveReason : undefined}>
            {c.saveDraft}
        </Button>
    );

    return (
        <AdminShell {...shellProps}>
            <UnsavedChangesGuard when={dirty} />
            <Stepper
                label={c.stepsLabel}
                steps={steps}
                onStepClick={(id) => {
                    if (id === 1) goStep(1);
                    else if (courseId) goStep(2);
                }}
                canSelect={(s) => s.id === 1 || Boolean(courseId)}
            />

            {step === 1 ? (
                <StepBasics
                    form={form}
                    update={update}
                    errors={errors}
                    lookups={{ ...lookups, usedMediaIds }}
                    lockedTypes={lockedTypes}
                    examLocked={examLocked}
                    cover={{ previewUrl, uploading, onPick: onPickCover, onRemove: () => {
                        setCoverFile(null);
                        update('coverImagePath', null);
                    } }}
                />
            ) : (
                <StepDetails
                    form={form}
                    update={update}
                    errors={errors}
                    lookups={{ ...lookups, quizzes, instructors: instructorOptions, courseId }}
                    activeSection={activeSection}
                    onJump={jumpTo}
                    isAdmin={isAdmin}
                />
            )}

            <ActionBar
                start={
                    step === 1 ? (
                        <Link href={ROUTES.list} className={buttonClasses({ variant: 'ghost' })}>
                            {c.cancel}
                        </Link>
                    ) : (
                        <Button variant="ghost" leadingIcon={ArrowLeft} onClick={() => goStep(1)} disabled={anyBusy}>
                            {c.back}
                        </Button>
                    )
                }
                end={
                    step === 1 ? (
                        <>
                            {draftButton}
                            <Button leadingIcon={ArrowRight} onClick={onNext} loading={busy === 'next'} disabled={anyBusy && busy !== 'next'}>
                                {c.next}
                            </Button>
                        </>
                    ) : (
                        <>
                            {draftButton}
                            <Button onClick={onSave} loading={busy === 'save'} disabled={anyBusy && busy !== 'save'}>
                                {c.save}
                            </Button>
                        </>
                    )
                }
            />

            <PublishChecklist
                open={checklistOpen}
                form={form}
                course={course}
                onCancel={() => (busy ? null : setChecklistOpen(false))}
                onConfirm={() => doSave(true)}
            />
        </AdminShell>
    );
}
