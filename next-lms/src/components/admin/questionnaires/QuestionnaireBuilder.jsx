'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ChevronDown, ChevronUp, CircleDot, Copy, Eye, GripVertical, PencilLine, Plus, Star, Trash2, X } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Badge, Breadcrumb, Button, ConfirmDialog, ErrorState, Field, Input, Skeleton, Switch, buttonClasses, cx, useToast } from '@/components/ui';
import UnsavedChangesGuard from '@/components/admin/common/UnsavedChangesGuard';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { ROUTES, createQuestionnaire, getQuestionnaire, getResults, replaceQuestionnaire } from './api';
import LearnerPreview from './LearnerPreview';
import {
    LIMITS,
    addQuestion,
    blankForm,
    blankSection,
    duplicateQuestion,
    formFromApi,
    moveQuestion,
    moveSection,
    newKey,
    numbering,
    payloadFrom,
    questionCount,
    removeQuestion,
    updateQuestion,
    validate,
} from './model';
import { q } from './strings';

const TYPE_ICON = { SCALE: Star, CHOICE: CircleDot, TEXT: PencilLine };

function IconAction({ label, icon: Icon, onClick, disabled, tone }) {
    return <Button variant="ghost" size="sm" icon={Icon} aria-label={label} onClick={onClick} disabled={disabled} className={tone === 'danger' ? 'text-danger ui-hover:text-danger-ink' : undefined} />;
}

/** Which existing questions already have answers (from the results API; no learner data). */
function answeredIds(results) {
    const set = new Set();
    for (const row of results?.questions || []) {
        const counts = row.counts;
        const total = Array.isArray(counts) ? counts.reduce((n, c) => n + (Number(c.count) || 0), 0) : Object.values(counts || {}).reduce((n, c) => n + (Number(c) || 0), 0);
        if (total > 0 || (Array.isArray(row.answers) && row.answers.length > 0)) set.add(Number(row.questionId));
    }
    return set;
}

/**
 * L-C2 builder (Figma 264:3564): question cards on the left (3 types,
 * required switch, move up / down across sections, duplicate, delete), "เพิ่ม
 * คำถาม" and "ตั้งค่า" on the right. Saves the whole structure (POST / PUT);
 * the server keeps answered items (409 ITEM_HAS_ANSWERS when it cannot).
 */
export default function QuestionnaireBuilder({ user, editId }) {
    const session = useSessionGuard();
    const { check } = session;
    const [load, setLoad] = useState(() => (editId ? { status: 'loading', api: null, error: null } : { status: 'ready', api: null, error: null }));
    const [answered, setAnswered] = useState(() => new Set());
    const seq = useRef(0);

    const fetchOne = useCallback(() => {
        if (!editId) return Promise.resolve();
        seq.current += 1;
        const mine = seq.current;
        return Promise.all([getQuestionnaire(editId), getResults(editId)]).then(([one, results]) => {
            if (mine !== seq.current) return;
            if (check(one)) {
                setLoad({ status: 'error', api: null, error: null });
                return;
            }
            if (one.ok && one.data?.questionnaire) {
                setLoad({ status: 'ready', api: one.data.questionnaire, error: null });
                if (results.ok) setAnswered(answeredIds(results.data));
            } else if (one.status === 404) setLoad({ status: 'notFound', api: null, error: null });
            else setLoad({ status: 'error', api: null, error: one.error?.message || null });
        });
    }, [editId, check]);

    useEffect(() => {
        fetchOne();
    }, [fetchOne]);

    const breadcrumb = <Breadcrumb items={[{ label: q.back, href: ROUTES.list }]} />;

    if (load.status !== 'ready') {
        let body;
        if (load.status === 'loading') {
            body = (
                <div aria-busy="true" className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
                    <div className="flex flex-col gap-4">
                        <Skeleton height={210} className="rounded-card" />
                        <Skeleton height={260} className="rounded-card" />
                    </div>
                    <Skeleton height={300} className="rounded-card" />
                </div>
            );
        } else if (load.status === 'notFound') {
            body = (
                <div className="flex flex-col items-start gap-4 rounded-card border border-line bg-surface p-6 shadow-elev-xs">
                    <p className="m-0 text-body text-ink">{q.notFound}</p>
                    <Link href={ROUTES.list} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                        {q.back}
                    </Link>
                </div>
            );
        } else {
            body = (
                <div className="rounded-card border border-line bg-surface">
                    <ErrorState title={q.loadOneError} message={load.error} onRetry={() => { setLoad({ status: 'loading', api: null, error: null }); fetchOne(); }} retryLabel={q.retry} />
                </div>
            );
        }
        return (
            <AdminShell user={user} activeHref={ROUTES.list} breadcrumb={breadcrumb} title={editId ? q.pageTitle : q.newTitle}>
                {body}
                {session.dialog}
            </AdminShell>
        );
    }

    return <Builder key={editId || 'new'} user={user} editId={editId} api={load.api} answered={answered} check={check} breadcrumb={breadcrumb} sessionDialog={session.dialog} />;
}

function Builder({ user, editId, api, answered, check, breadcrumb, sessionDialog }) {
    const router = useRouter();
    const toast = useToast();
    const initial = useMemo(() => (api ? formFromApi(api) : blankForm()), [api]);
    const [form, setForm] = useState(initial);
    const [errors, setErrors] = useState({});
    const [formError, setFormError] = useState('');
    const [pending, setPending] = useState(false);
    const [saved, setSaved] = useState(false);
    const [previewing, setPreviewing] = useState(false);
    const [confirm, setConfirm] = useState(null); // { kind: 'question', key, n, text } | { kind: 'section', key, n, count }
    const lock = useRef(false);
    const rootRef = useRef(null);
    const focusNext = useRef(null);

    const initialJson = useMemo(() => JSON.stringify(payloadFrom(initial, { withIds: true })), [initial]);
    const dirty = !saved && JSON.stringify(payloadFrom(form, { withIds: true })) !== initialJson;
    const numbers = numbering(form);
    const total = questionCount(form);
    const multi = form.sections.length > 1;
    const errorCount = Object.keys(errors).length;

    // Focus the text box of a question just added.
    useEffect(() => {
        if (!focusNext.current) return;
        const el = rootRef.current?.querySelector(`[data-focus="${focusNext.current}"]`);
        focusNext.current = null;
        el?.focus();
    });

    const edit = (next) => {
        setForm(next);
        if (errorCount) setErrors(validate(next));
    };
    const patchQ = (key, patch) => edit(updateQuestion(form, key, patch));

    const add = (type, sectionKey) => {
        const { form: next, question } = addQuestion(form, type, sectionKey);
        focusNext.current = question.key;
        edit(next);
    };

    const askRemoveQuestion = (question) => {
        if (question.id != null && answered.has(Number(question.id))) {
            setConfirm({ kind: 'question', key: question.key, n: numbers.get(question.key), text: question.text });
            return;
        }
        edit(removeQuestion(form, question.key));
    };

    const askRemoveSection = (section, n) => {
        if (section.questions.length === 0) {
            edit({ ...form, sections: form.sections.filter((s) => s.key !== section.key) });
            return;
        }
        setConfirm({ kind: 'section', key: section.key, n, count: section.questions.length });
    };

    const save = async () => {
        if (lock.current) return;
        const next = validate(form);
        setErrors(next);
        setFormError('');
        if (Object.keys(next).length) {
            const first = rootRef.current?.querySelector('[aria-invalid="true"]');
            first?.focus();
            return;
        }
        lock.current = true;
        setPending(true);
        try {
            const body = payloadFrom(form, { withIds: Boolean(editId) });
            const result = editId ? await replaceQuestionnaire(editId, body) : await createQuestionnaire(body);
            if (check(result)) return;
            if (!result.ok) {
                setFormError(result.error?.code === 'ITEM_HAS_ANSWERS' ? q.itemHasAnswers : result.error?.message || q.failed);
                return;
            }
            setSaved(true);
            toast.success(editId ? q.saved : q.created);
            router.push(ROUTES.list);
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
            title={form.title.trim() || (editId ? q.pageTitle : q.newTitle)}
            actions={
                <>
                    <Link href={ROUTES.list} className={buttonClasses({ variant: 'secondary' })}>
                        {q.cancel}
                    </Link>
                    <Button variant="secondary" leadingIcon={Eye} onClick={() => setPreviewing(true)}>
                        {q.preview}
                    </Button>
                    <Button onClick={save} loading={pending}>
                        {q.save}
                    </Button>
                </>
            }
        >
            <UnsavedChangesGuard when={dirty} />
            {errorCount || formError ? (
                <div role="alert" className="flex items-start gap-2.5 rounded-control border border-danger-line bg-danger-soft p-3 text-body-sm text-danger-ink">
                    <X aria-hidden="true" size={18} className="mt-px shrink-0 text-danger" />
                    <p className="m-0 min-w-0">{formError || errors.structure || q.errSummary(errorCount)}</p>
                </div>
            ) : null}

            <div ref={rootRef} className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
                <div className="flex min-w-0 flex-col gap-4">
                    {form.sections.map((section, si) => (
                        <section key={section.key} aria-label={q.sectionLabel(si + 1)} className="flex min-w-0 flex-col gap-4">
                            {multi ? (
                                <div className="flex flex-wrap items-end gap-2 rounded-card border border-line-subtle bg-subtle px-4 py-3">
                                    <div className="min-w-0 flex-1">
                                        <Field label={q.sectionLabel(si + 1)} error={errors[`s:${section.key}`]}>
                                            <Input value={section.title} placeholder={q.sectionTitle} maxLength={LIMITS.sectionTitle + 20} onChange={(event) => edit({ ...form, sections: form.sections.map((s) => (s.key === section.key ? { ...s, title: event.target.value } : s)) })} />
                                        </Field>
                                    </div>
                                    <div className="flex items-center gap-1 pb-1">
                                        <IconAction label={q.sectionUp(si + 1)} icon={ChevronUp} disabled={si === 0} onClick={() => edit(moveSection(form, section.key, -1))} />
                                        <IconAction label={q.sectionDown(si + 1)} icon={ChevronDown} disabled={si === form.sections.length - 1} onClick={() => edit(moveSection(form, section.key, 1))} />
                                        <IconAction label={q.sectionRemove(si + 1)} icon={Trash2} tone="danger" onClick={() => askRemoveSection(section, si + 1)} />
                                    </div>
                                </div>
                            ) : null}
                            {section.questions.length === 0 ? <p className="m-0 rounded-card border border-dashed border-line-input px-5 py-6 text-center text-body text-ink-2">{q.sectionEmpty}</p> : null}
                            {section.questions.map((question) => {
                                const n = numbers.get(question.key);
                                const qErr = errors[`q:${question.key}`];
                                return (
                                    <article key={question.key} aria-label={q.questionNo(n)} className={cx('flex min-w-0 flex-col gap-4 rounded-card border bg-surface p-5 shadow-elev-xs max-sm:p-4', qErr || errors[`q:${question.key}:options`] ? 'border-danger-line' : 'border-line')}>
                                        <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                                            <GripVertical aria-hidden="true" size={20} className="shrink-0 text-ink-3" />
                                            <span className="text-body font-semibold text-ink">{q.questionNo(n)}</span>
                                            <Badge>{q.type[question.type]}</Badge>
                                            <span className="flex items-center gap-2">
                                                <Switch label={q.required} aria-label={q.requiredOf(n)} checked={question.required} onCheckedChange={(required) => patchQ(question.key, { required })} />
                                            </span>
                                            <span className="ml-auto flex items-center gap-0.5">
                                                <IconAction label={q.moveUp(n)} icon={ChevronUp} disabled={n === 1} onClick={() => edit(moveQuestion(form, question.key, -1))} />
                                                <IconAction label={q.moveDown(n)} icon={ChevronDown} disabled={n === total} onClick={() => edit(moveQuestion(form, question.key, 1))} />
                                                <IconAction label={q.duplicate(n)} icon={Copy} disabled={total >= LIMITS.questions} onClick={() => edit(duplicateQuestion(form, question.key))} />
                                                <IconAction label={q.remove(n)} icon={Trash2} tone="danger" onClick={() => askRemoveQuestion(question)} />
                                            </span>
                                        </div>
                                        <Field label={q.questionLabel} required error={qErr}>
                                            <Input data-focus={question.key} value={question.text} maxLength={LIMITS.text + 20} onChange={(event) => patchQ(question.key, { text: event.target.value })} />
                                        </Field>

                                        {question.type === 'SCALE' ? (
                                            <div className="flex flex-col gap-3">
                                                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                                                    <Field label={q.minLabel} error={errors[`q:${question.key}:min`]}>
                                                        <Input value={question.scaleMinLabel} maxLength={LIMITS.scaleLabel + 10} onChange={(event) => patchQ(question.key, { scaleMinLabel: event.target.value })} />
                                                    </Field>
                                                    <Field label={q.maxLabel} error={errors[`q:${question.key}:max`]}>
                                                        <Input value={question.scaleMaxLabel} maxLength={LIMITS.scaleLabel + 10} onChange={(event) => patchQ(question.key, { scaleMaxLabel: event.target.value })} />
                                                    </Field>
                                                </div>
                                                <p aria-hidden="true" className="m-0 flex flex-wrap items-center gap-2 text-body-sm text-ink-2">
                                                    <span>{question.scaleMinLabel}</span>
                                                    {[1, 2, 3, 4, 5].map((v) => (
                                                        <span key={v} className="inline-flex size-9 items-center justify-center rounded-pill border border-line-input text-body text-ink">
                                                            {v}
                                                        </span>
                                                    ))}
                                                    <span>{question.scaleMaxLabel}</span>
                                                </p>
                                            </div>
                                        ) : null}

                                        {question.type === 'CHOICE' ? (
                                            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0" aria-describedby={errors[`q:${question.key}:options`] ? `opt-err-${question.key}` : undefined}>
                                                <legend className="sr-only">{q.questionNo(n)}</legend>
                                                {question.options.map((option, oi) => (
                                                    <div key={option.key} className="flex items-start gap-2">
                                                        <span aria-hidden="true" className="mt-3 inline-block size-4 shrink-0 rounded-pill border border-line-input" />
                                                        <div className="min-w-0 flex-1">
                                                            <Field label={q.optionLabel(oi + 1)} error={errors[`o:${option.key}`]} className="[&>label]:sr-only">
                                                                <Input
                                                                    value={option.label}
                                                                    placeholder={q.optionLabel(oi + 1)}
                                                                    maxLength={LIMITS.option + 20}
                                                                    onChange={(event) => patchQ(question.key, { options: question.options.map((o) => (o.key === option.key ? { ...o, label: event.target.value } : o)) })}
                                                                />
                                                            </Field>
                                                        </div>
                                                        <IconAction
                                                            label={q.removeOption(oi + 1)}
                                                            icon={X}
                                                            disabled={question.options.length <= LIMITS.optionsMin}
                                                            onClick={() => patchQ(question.key, { options: question.options.filter((o) => o.key !== option.key) })}
                                                        />
                                                    </div>
                                                ))}
                                                {errors[`q:${question.key}:options`] ? (
                                                    <p id={`opt-err-${question.key}`} className="m-0 text-body-sm text-danger-ink">
                                                        {errors[`q:${question.key}:options`]}
                                                    </p>
                                                ) : null}
                                                <Button
                                                    variant="ghost"
                                                    size="sm"
                                                    leadingIcon={Plus}
                                                    className="w-fit"
                                                    disabled={question.options.length >= LIMITS.optionsMax}
                                                    onClick={() => patchQ(question.key, { options: [...question.options, { key: newKey('o'), id: null, label: '' }] })}
                                                >
                                                    {q.addOption}
                                                </Button>
                                            </fieldset>
                                        ) : null}

                                        {question.type === 'TEXT' ? (
                                            <div aria-hidden="true" className="min-h-[72px] rounded-control border border-line-input bg-subtle px-3.5 py-3 text-body text-ink-3">
                                                {q.textPlaceholder}
                                            </div>
                                        ) : null}
                                    </article>
                                );
                            })}
                        </section>
                    ))}
                </div>

                <div className="flex flex-col gap-4 lg:sticky lg:top-20">
                    <section aria-labelledby="add-title" className="flex flex-col gap-3 rounded-card border border-line bg-surface p-5 shadow-elev-xs">
                        <h2 id="add-title" className="m-0 text-h4 text-ink">
                            {q.addTitle}
                        </h2>
                        {['SCALE', 'CHOICE', 'TEXT'].map((type) => (
                            <Button key={type} variant="secondary" block leadingIcon={TYPE_ICON[type]} onClick={() => add(type)} disabled={pending || total >= LIMITS.questions}>
                                {q.type[type]}
                            </Button>
                        ))}
                        <Button
                            variant="ghost"
                            leadingIcon={Plus}
                            disabled={form.sections.length >= LIMITS.sections}
                            onClick={() => edit({ ...form, sections: [...form.sections, blankSection()] })}
                        >
                            {q.addSection}
                        </Button>
                    </section>
                    <section aria-labelledby="settings-title" className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 shadow-elev-xs">
                        <h2 id="settings-title" className="m-0 text-h4 text-ink">
                            {q.settingsTitle}
                        </h2>
                        <Field label={q.titleLabel} required error={errors.title}>
                            <Input value={form.title} maxLength={LIMITS.title + 20} onChange={(event) => edit({ ...form, title: event.target.value })} />
                        </Field>
                        <div className="flex items-center justify-between gap-3">
                            <span id="enabled-label" className="text-body text-ink">
                                {q.enabledLabel}
                            </span>
                            <Switch aria-labelledby="enabled-label" checked={form.enabled} onCheckedChange={(enabled) => edit({ ...form, enabled })} />
                        </div>
                        <div className="flex items-center justify-between gap-3">
                            <span id="cert-label" className="text-body text-ink">
                                {q.requiredForCertificate}
                            </span>
                            <Switch aria-labelledby="cert-label" checked={form.requiredForCertificate} onCheckedChange={(requiredForCertificate) => edit({ ...form, requiredForCertificate })} />
                        </div>
                    </section>
                </div>
            </div>

            {previewing ? <LearnerPreview form={form} onClose={() => setPreviewing(false)} /> : null}

            <ConfirmDialog
                open={confirm?.kind === 'question'}
                tone="danger"
                size="md"
                title={q.removeAnsweredTitle(confirm?.n || '')}
                details={confirm?.kind === 'question' ? [{ label: q.removeAnsweredDetail, value: confirm.text || '—' }] : []}
                warning={q.removeAnsweredWarning}
                confirmLabel={q.removeConfirm}
                onCancel={() => setConfirm(null)}
                onConfirm={() => {
                    edit(removeQuestion(form, confirm.key));
                    setConfirm(null);
                }}
            />
            <ConfirmDialog
                open={confirm?.kind === 'section'}
                tone="danger"
                size="md"
                title={q.removeSectionTitle(confirm?.n || '')}
                details={confirm?.kind === 'section' ? [{ label: q.removeSectionCount, value: q.questions(confirm.count) }] : []}
                warning={q.removeSectionWarning}
                warningTone="danger"
                confirmLabel={q.removeConfirm}
                onCancel={() => setConfirm(null)}
                onConfirm={() => {
                    edit({ ...form, sections: form.sections.filter((s) => s.key !== confirm.key) });
                    setConfirm(null);
                }}
            />
            {sessionDialog}
        </AdminShell>
    );
}
