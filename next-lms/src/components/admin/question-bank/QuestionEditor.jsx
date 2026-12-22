'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Check, Plus, X } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, Button, Checkbox, ErrorState, Field, Input, RadioGroup, Select, Skeleton, Textarea, buttonClasses, useToast } from '@/components/ui';
import { cx, focusRing } from '@/components/ui/cx';
import { FormCard, FieldGrid } from '@/components/admin/common/FormCard';
import UnsavedChangesGuard from '@/components/admin/common/UnsavedChangesGuard';
import { Segmented, TagInput } from '@/components/admin/media/common';
import { QB_ROUTES, createQuestion, getBank, getQuestion, updateQuestion } from './api';
import {
    DIFFICULTIES,
    TYPES,
    acceptedList,
    addDistractor,
    addOption,
    addPair,
    emptyQuestionForm,
    fieldOfApi,
    formFromQuestion,
    letterOf,
    qbErrorText,
    questionPayload,
    removeOption,
    toggleCorrect,
    validateQuestion,
} from './model';
import { q } from './strings';

const fid = (key) => `qe-${String(key).replace(/[^a-zA-Z0-9]+/g, '-')}`;
const iconBtn = cx('inline-flex size-9 shrink-0 items-center justify-center rounded-control text-ink-2 ui-hover:bg-muted ui-hover:text-ink disabled:cursor-not-allowed disabled:opacity-40', focusRing);

/** What the learner sees, with the correct answer marked (staff only). */
function Preview({ form }) {
    const correctMark = (on) => (on ? <Check aria-label={q.previewAnswer} size={16} className="shrink-0 text-success" /> : <span className="size-4 shrink-0" />);
    return (
        <div className="flex flex-col gap-3">
            <p className="m-0 whitespace-pre-wrap text-body text-ink [overflow-wrap:anywhere]">{form.stem.trim() || '—'}</p>
            {form.mediaUrl.trim().startsWith('/') && !form.mediaUrl.trim().startsWith('//') ? (
                <img src={form.mediaUrl.trim()} alt="" className="max-h-48 w-full rounded-panel border border-line-subtle object-contain" />
            ) : null}
            {form.type === 'single_choice' || form.type === 'multiple_choice' ? (
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    {form.options.map((o) => {
                        const on = form.correct.includes(o.id);
                        return (
                            <li key={o.id} className={cx('flex items-start gap-2.5 rounded-panel border px-3 py-2 text-body', on ? 'border-success bg-success-soft text-ink' : 'border-line text-ink')}>
                                <span className="font-semibold text-ink-3">{letterOf(o.id)}.</span>
                                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{o.text || '—'}</span>
                                {correctMark(on)}
                            </li>
                        );
                    })}
                </ul>
            ) : null}
            {form.type === 'true_false' ? (
                <ul className="m-0 flex list-none gap-2 p-0">
                    {['true', 'false'].map((v) => (
                        <li key={v} className={cx('flex flex-1 items-center justify-between gap-2 rounded-panel border px-3 py-2 text-body', form.truth === v ? 'border-success bg-success-soft' : 'border-line')}>
                            {v === 'true' ? q.trueText : q.falseText}
                            {correctMark(form.truth === v)}
                        </li>
                    ))}
                </ul>
            ) : null}
            {form.type === 'fill_blank' ? (
                <div className="flex flex-col gap-2">
                    <div className="flex h-10 items-center rounded-field border border-line-input px-4 text-body text-ink-3">{q.previewBlank}</div>
                    <p className="m-0 text-body-sm text-success-ink">{`${q.previewAnswer}: ${acceptedList(form.accepted).join(' · ') || '—'}`}</p>
                </div>
            ) : null}
            {form.type === 'matching' ? (
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    {form.pairs.map((p) => (
                        <li key={p.left.id} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-body">
                            <span className="rounded-panel border border-line px-3 py-2 [overflow-wrap:anywhere]">{p.left.text || '—'}</span>
                            <span aria-hidden="true" className="text-ink-3">
                                →
                            </span>
                            <span className="rounded-panel border border-success bg-success-soft px-3 py-2 [overflow-wrap:anywhere]">{p.right.text || '—'}</span>
                        </li>
                    ))}
                    {form.distractors.map((d) => (
                        <li key={d.id} className="grid grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 text-body">
                            <span />
                            <span />
                            <span className="rounded-panel border border-line px-3 py-2 text-ink-2 [overflow-wrap:anywhere]">{d.text || '—'}</span>
                        </li>
                    ))}
                </ul>
            ) : null}
        </div>
    );
}

/**
 * Add / edit one bank question: full page with a live learner preview.
 * Type-specific answer editors follow the spec payloads (§3); a content
 * change makes a new version on the server, and running attempts keep theirs.
 */
export default function QuestionEditor({ user, bankId, questionId }) {
    const router = useRouter();
    const toast = useToast();
    const params = useSearchParams();
    const isNew = questionId === 'new';
    const [categories, setCategories] = useState({ status: 'loading', data: [], bank: null });
    const [load, setLoad] = useState({ status: isNew ? 'ready' : 'loading', stats: null, version: null, error: null });
    const [form, setForm] = useState(() => emptyQuestionForm(/^\d+$/.test(String(params.get('cat') || '')) ? params.get('cat') : ''));
    const [saved, setSaved] = useState(() => JSON.stringify(form));
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);

    useEffect(() => {
        let cancelled = false;
        getBank(bankId).then((res) => {
            if (!cancelled) setCategories({ status: res.ok ? 'ready' : 'error', data: res.ok ? res.data?.categories || [] : [], bank: res.ok ? res.data?.bank : null });
        });
        return () => {
            cancelled = true;
        };
    }, [bankId]);

    const apply = useCallback((res) => {
        if (res.ok && res.data?.question) {
            const next = formFromQuestion(res.data.question);
            setForm(next);
            setSaved(JSON.stringify(next));
            setLoad({ status: 'ready', stats: res.data.stats || null, version: res.data.question.version, error: null });
        } else setLoad({ status: 'error', stats: null, version: null, error: res.error });
    }, []);
    const fetchQuestion = useCallback(() => (isNew ? Promise.resolve() : getQuestion(questionId).then(apply)), [isNew, questionId, apply]);
    useEffect(() => {
        fetchQuestion();
    }, [fetchQuestion]);

    const patch = (next) => {
        setForm(next);
        setErrors({});
    };
    const set = (key) => (value) => {
        setForm((prev) => ({ ...prev, [key]: value }));
        setErrors((prev) => {
            if (!(key in prev)) return prev;
            const next = { ...prev };
            delete next[key];
            return next;
        });
    };

    async function onSave(andNext = false) {
        if (busy) return;
        const errs = validateQuestion(form);
        if (Object.keys(errs).length) {
            setErrors(errs);
            toast.error(q.toastFix(Object.keys(errs).length));
            const first = document.getElementById(fid(Object.keys(errs)[0]));
            first?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
            return;
        }
        setBusy(true);
        const body = questionPayload(form);
        const res = isNew ? await createQuestion(bankId, body) : await updateQuestion(questionId, body);
        setBusy(false);
        if (!res.ok) {
            const key = fieldOfApi(res.error?.field, form.type);
            if (key) setErrors({ [key]: qbErrorText(res) });
            toast.error(qbErrorText(res));
            return;
        }
        setSaved(JSON.stringify(form));
        if (isNew && andNext) {
            const next = emptyQuestionForm(form.categoryId);
            next.type = form.type;
            next.difficulty = form.difficulty;
            setForm(next);
            setSaved(JSON.stringify(next));
            toast.success(q.createdNext);
            return;
        }
        toast.success(isNew ? q.created : q.saved);
        router.push(QB_ROUTES.bank(bankId));
    }

    const title = isNew ? q.addQuestionTitle : q.editQuestionTitle;
    const shell = {
        user,
        activeHref: QB_ROUTES.banks,
        title,
        breadcrumb: <Breadcrumb items={[{ label: categories.bank?.title || q.title, href: QB_ROUTES.bank(bankId) }]} />,
    };
    if (load.status !== 'ready') {
        return (
            <AdminShell {...shell}>
                {load.status === 'loading' ? (
                    <div aria-busy="true" className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
                        <Skeleton height={520} className="w-full" rounded="rounded-card" />
                        <Skeleton height={320} className="w-full" rounded="rounded-card" />
                    </div>
                ) : (
                    <div className="rounded-card border border-line bg-surface">
                        <ErrorState title={q.loadQuestionError} message={load.error?.message} onRetry={load.error?.code === 'QUESTION_NOT_FOUND' ? undefined : fetchQuestion} />
                        <div className="flex justify-center pb-8">
                            <Link href={QB_ROUTES.bank(bankId)} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                                {q.backToBank}
                            </Link>
                        </div>
                    </div>
                )}
            </AdminShell>
        );
    }

    const dirty = JSON.stringify(form) !== saved;
    const categoryOptions = categories.data.map((c) => ({ value: String(c.id), label: c.name }));
    const choice = form.type === 'single_choice' || form.type === 'multiple_choice';

    return (
        <AdminShell
            {...shell}
            actions={
                <>
                    <Link href={QB_ROUTES.bank(bankId)} className={buttonClasses({ variant: 'secondary' })}>
                        {q.cancel}
                    </Link>
                    {isNew ? (
                        <Button variant="secondary" onClick={() => onSave(true)} disabled={busy}>
                            {q.saveAndNext}
                        </Button>
                    ) : null}
                    <Button onClick={() => onSave(false)} loading={busy}>
                        {q.save}
                    </Button>
                </>
            }
        >
            <UnsavedChangesGuard when={dirty && !busy} />
            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
                <div className="flex min-w-0 flex-col gap-5">
                    <FormCard title={q.cardQuestion}>
                        <FieldGrid>
                            <Field id={fid('categoryId')} label={q.category} required error={errors.categoryId}>
                                {categories.status === 'loading' ? (
                                    <Skeleton height={40} className="w-full" rounded="rounded-field" />
                                ) : (
                                    <Select options={categoryOptions} value={form.categoryId} onChange={set('categoryId')} placeholder={q.err.category} />
                                )}
                            </Field>
                            <Field id={fid('type')} label={q.typeLabel} required>
                                <Select
                                    options={TYPES.map((t) => ({ value: t, label: q.type[t] }))}
                                    value={form.type}
                                    onChange={(v) => patch({ ...form, type: v, correct: v === 'single_choice' ? form.correct.slice(0, 1) : form.correct })}
                                />
                            </Field>
                        </FieldGrid>
                        <Segmented id={fid('difficulty')} label={q.difficultyLabel} value={form.difficulty} onChange={set('difficulty')} options={DIFFICULTIES.map((d) => ({ value: d, label: q.difficulty[d] }))} />
                        <Field id={fid('stem')} label={q.stem} required error={errors.stem}>
                            <Textarea rows={4} maxLength={4000} value={form.stem} onChange={(e) => set('stem')(e.target.value)} />
                        </Field>
                        <Field id={fid('mediaUrl')} label={q.mediaUrl} error={errors.mediaUrl}>
                            <Input value={form.mediaUrl} maxLength={500} placeholder="/images/…" spellCheck={false} onChange={(e) => set('mediaUrl')(e.target.value)} />
                        </Field>
                    </FormCard>

                    <FormCard title={q.cardAnswers} invalid={Boolean(errors.options || errors.correct || errors.accepted || errors.pairs || Object.keys(errors).some((k) => k.startsWith('option.')))}>
                        {choice ? (
                            <div id={fid('correct')} className="flex flex-col gap-2.5">
                                {form.options.map((o) => {
                                    const isOn = form.correct.includes(o.id);
                                    return (
                                        <div key={o.id} className="flex items-start gap-2">
                                            <span className="mt-2.5 w-5 shrink-0 text-center font-semibold text-ink-3">{letterOf(o.id)}</span>
                                            <div className="min-w-0 flex-1">
                                                <Field id={fid(`option.${o.id}`)} label={q.option(letterOf(o.id))} error={errors[`option.${o.id}`]} className="[&>label]:sr-only">
                                                    <Input value={o.text} maxLength={500} onChange={(e) => patch({ ...form, options: form.options.map((x) => (x.id === o.id ? { ...x, text: e.target.value } : x)) })} />
                                                </Field>
                                            </div>
                                            <div className="mt-2.5 shrink-0">
                                                <Checkbox label={<span className="sr-only">{q.markCorrect(letterOf(o.id))}</span>} checked={isOn} onChange={() => patch(toggleCorrect(form, o.id))} />
                                            </div>
                                            <button
                                                type="button"
                                                className={cx(iconBtn, 'mt-0.5')}
                                                aria-label={q.removeOption(letterOf(o.id))}
                                                disabled={form.options.length <= 2}
                                                onClick={() => patch(removeOption(form, o.id))}
                                            >
                                                <X aria-hidden="true" size={18} />
                                            </button>
                                        </div>
                                    );
                                })}
                                {errors.correct || errors.options ? <p className="m-0 text-body-sm text-danger-ink">{errors.correct || errors.options}</p> : null}
                                <div>
                                    <Button size="sm" variant="secondary" leadingIcon={Plus} disabled={form.options.length >= 8} onClick={() => patch(addOption(form))}>
                                        {q.addOption}
                                    </Button>
                                </div>
                            </div>
                        ) : null}
                        {form.type === 'true_false' ? (
                            <div id={fid('truth')}>
                                <RadioGroup
                                    name={fid('truth-group')}
                                    label={q.correct}
                                    orientation="horizontal"
                                    value={form.truth}
                                    onChange={(v) => patch({ ...form, truth: v })}
                                    options={[
                                        { value: 'true', label: q.trueText },
                                        { value: 'false', label: q.falseText },
                                    ]}
                                />
                            </div>
                        ) : null}
                        {form.type === 'fill_blank' ? (
                            <Field id={fid('accepted')} label={q.accepted} required error={errors.accepted}>
                                <Textarea rows={4} aria-description={q.acceptedHint} value={form.accepted} onChange={(e) => set('accepted')(e.target.value)} />
                            </Field>
                        ) : null}
                        {form.type === 'matching' ? (
                            <div id={fid('pairs')} className="flex flex-col gap-2.5">
                                <div className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_36px] gap-2 text-body-sm font-medium text-ink-3">
                                    <span>{q.left}</span>
                                    <span>{q.right}</span>
                                    <span />
                                </div>
                                {form.pairs.map((p, i) => (
                                    <div key={p.left.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_36px] items-center gap-2">
                                        <Input
                                            aria-label={q.pairLeft(i + 1)}
                                            value={p.left.text}
                                            maxLength={500}
                                            onChange={(e) => patch({ ...form, pairs: form.pairs.map((x, j) => (j === i ? { ...x, left: { ...x.left, text: e.target.value } } : x)) })}
                                        />
                                        <Input
                                            aria-label={q.pairRight(i + 1)}
                                            value={p.right.text}
                                            maxLength={500}
                                            onChange={(e) => patch({ ...form, pairs: form.pairs.map((x, j) => (j === i ? { ...x, right: { ...x.right, text: e.target.value } } : x)) })}
                                        />
                                        <button
                                            type="button"
                                            className={iconBtn}
                                            aria-label={q.removePair(i + 1)}
                                            disabled={form.pairs.length <= 2}
                                            onClick={() => patch({ ...form, pairs: form.pairs.filter((_, j) => j !== i) })}
                                        >
                                            <X aria-hidden="true" size={18} />
                                        </button>
                                    </div>
                                ))}
                                {form.distractors.length ? <span className="pt-1 text-body-sm font-medium text-ink-3">{q.distractors}</span> : null}
                                {form.distractors.map((d, i) => (
                                    <div key={d.id} className="grid grid-cols-[minmax(0,1fr)_minmax(0,1fr)_36px] items-center gap-2">
                                        <span />
                                        <Input
                                            aria-label={q.distractor(i + 1)}
                                            value={d.text}
                                            maxLength={500}
                                            onChange={(e) => patch({ ...form, distractors: form.distractors.map((x, j) => (j === i ? { ...x, text: e.target.value } : x)) })}
                                        />
                                        <button type="button" className={iconBtn} aria-label={q.removeDistractor(i + 1)} onClick={() => patch({ ...form, distractors: form.distractors.filter((_, j) => j !== i) })}>
                                            <X aria-hidden="true" size={18} />
                                        </button>
                                    </div>
                                ))}
                                {errors.pairs ? <p className="m-0 text-body-sm text-danger-ink">{errors.pairs}</p> : null}
                                <div className="flex flex-wrap gap-2">
                                    <Button size="sm" variant="secondary" leadingIcon={Plus} disabled={form.pairs.length >= 8} onClick={() => patch(addPair(form))}>
                                        {q.addPair}
                                    </Button>
                                    <Button size="sm" variant="ghost" leadingIcon={Plus} onClick={() => patch(addDistractor(form))}>
                                        {q.addDistractor}
                                    </Button>
                                </div>
                            </div>
                        ) : null}
                    </FormCard>

                    <FormCard title={q.cardMore}>
                        <FieldGrid>
                            <Field id={fid('points')} label={q.points} required error={errors.points}>
                                <Input inputMode="decimal" maxLength={6} value={form.points} onChange={(e) => set('points')(e.target.value.replace(/[^\d.]/g, ''))} className="tabular-nums" />
                            </Field>
                            <Field id={fid('exclusionGroup')} label={q.exclusionGroup} error={errors.exclusionGroup}>
                                <Input value={form.exclusionGroup} maxLength={64} spellCheck={false} onChange={(e) => set('exclusionGroup')(e.target.value)} />
                            </Field>
                        </FieldGrid>
                        <Field id={fid('tags')} label={q.tags} error={errors.tags}>
                            <TagInput id={fid('tags-input')} value={form.tags} onChange={set('tags')} placeholder={q.tagsPlaceholder} max={20} maxLength={40} />
                        </Field>
                        <Field id={fid('explanation')} label={q.explanation} error={errors.explanation}>
                            <Textarea rows={3} maxLength={4000} value={form.explanation} onChange={(e) => set('explanation')(e.target.value)} />
                        </Field>
                    </FormCard>
                </div>

                <div className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-24">
                    <FormCard title={q.cardPreview}>
                        <Preview form={form} />
                    </FormCard>
                    {!isNew ? (
                        <FormCard title={q.cardStats}>
                            <dl className="m-0 grid grid-cols-3 gap-3 text-center">
                                {[
                                    [q.statsAttempts, load.stats?.attempts ?? q.noStats],
                                    [q.statsCorrect, load.stats?.correctRate === null || load.stats?.correctRate === undefined ? q.noStats : `${Math.round(load.stats.correctRate * 100)}%`],
                                    [q.statsVersion, load.version ?? q.noStats],
                                ].map(([label, value]) => (
                                    <div key={label} className="flex flex-col gap-1 rounded-panel bg-subtle px-2 py-3">
                                        <dt className="text-caption text-ink-3">{label}</dt>
                                        <dd className="m-0 text-body-lg font-semibold tabular-nums text-ink">{value}</dd>
                                    </div>
                                ))}
                            </dl>
                        </FormCard>
                    ) : null}
                </div>
            </div>
        </AdminShell>
    );
}
