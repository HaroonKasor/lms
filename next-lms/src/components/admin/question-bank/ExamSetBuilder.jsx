'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Lock, Percent, Plus, Search, X } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, Button, Checkbox, ErrorState, Field, Input, Modal, RadioGroup, Select, Skeleton, Switch, buttonClasses, useToast } from '@/components/ui';
import { cx, focusRing } from '@/components/ui/cx';
import { FormCard, FieldGrid } from '@/components/admin/common/FormCard';
import UnsavedChangesGuard from '@/components/admin/common/UnsavedChangesGuard';
import { QB_ROUTES, createQuiz, getBank, getQuestion, getQuiz, listBanks, listCourses, listQuestions, saveQuizRules } from './api';
import { DIFFICULTIES, MAX_TOTAL, qbErrorText, rulesPayload, splitCounts, validateSet } from './model';
import { DifficultyPill } from './parts';
import { q } from './strings';

const fid = (key) => `es-${String(key).replace(/[^a-zA-Z0-9]+/g, '-')}`;
const iconBtn = cx('inline-flex size-9 shrink-0 items-center justify-center rounded-control text-ink-2 ui-hover:bg-muted ui-hover:text-ink disabled:cursor-not-allowed disabled:opacity-40', focusRing);
const REVIEW = ['none', 'score', 'answers'];
// Course titles repeat (copies, rounds), so the code goes first.
const courseLabel = (c) => (c.courseCode ? `${c.courseCode} · ${c.title}` : c.title);

let ruleSeq = 0;
const newRule = (patch = {}) => {
    ruleSeq += 1;
    return { key: `r${ruleSeq}`, bankId: '', categoryId: '', difficulty: '', count: '5', ...patch };
};

const emptySet = () => ({
    courseId: '',
    title: '',
    passingScore: '60',
    timeLimitMin: '',
    maxAttempts: '',
    publish: false,
    rules: [],
    fixed: [],
    shuffleQuestions: true,
    shuffleOptions: true,
    reviewMode: 'score',
});

function formFromQuiz(quiz) {
    return {
        ...emptySet(),
        courseId: String(quiz.courseId || ''),
        title: quiz.title || '',
        passingScore: String(quiz.passingScore ?? ''),
        timeLimitMin: quiz.timeLimitMin ? String(quiz.timeLimitMin) : '',
        maxAttempts: quiz.maxAttempts ? String(quiz.maxAttempts) : '',
        publish: quiz.status === 'published',
        rules: (quiz.rules || []).map((r) => newRule({ bankId: String(r.bankId || ''), categoryId: r.categoryId ? String(r.categoryId) : '', difficulty: r.difficulty || '', count: String(r.count) })),
        fixed: (quiz.fixedQuestionIds || []).map((id) => ({ id: String(id), stem: null })),
        shuffleQuestions: Boolean(quiz.shuffleQuestions),
        shuffleOptions: Boolean(quiz.shuffleOptions),
        reviewMode: REVIEW.includes(quiz.reviewMode) ? quiz.reviewMode : 'score',
    };
}
// The saved snapshot ignores fixed-question stems, which arrive later.
const snapshot = (form) => JSON.stringify({ ...form, rules: form.rules.map(({ key, ...r }) => r), fixed: form.fixed.map((f) => f.id) });

/** Active questions a rule can draw from, from the bank's per-category counts. */
export function availableFor(rule, categories) {
    if (!categories) return null;
    const pool = rule.categoryId ? categories.filter((c) => String(c.id) === String(rule.categoryId)) : categories;
    return pool.reduce((sum, c) => sum + (rule.difficulty ? Number(c.byDifficulty?.[rule.difficulty] || 0) : Number(c.questionCount || 0)), 0);
}

/** Server field ("rules.2.bankId", "passingScore" …) → our error key. */
function errorKeyOf(field) {
    const m = /^rules\.(\d+)(?:\.(\w+))?$/.exec(String(field || ''));
    if (m) return `rule.${m[1]}.${m[2] === 'categoryId' ? 'categoryId' : m[2] === 'bankId' ? 'bankId' : 'count'}`;
    if (field === 'fixedQuestionIds') return 'fixed';
    return ['courseId', 'title', 'passingScore', 'timeLimitMin', 'maxAttempts', 'rules'].includes(field) ? field : null;
}

function SplitDialog({ banks, loadBank, bankInfo, onClose, onApply }) {
    const [bankId, setBankId] = useState(banks[0]?.value || '');
    const [categoryId, setCategoryId] = useState('');
    const [total, setTotal] = useState('20');
    const [pct, setPct] = useState({ easy: '30', medium: '50', hard: '20' });
    const [error, setError] = useState(null);
    const ref = useRef(null);
    useEffect(() => {
        if (bankId) loadBank(bankId);
    }, [bankId, loadBank]);
    const categories = bankInfo[bankId]?.categories || [];
    const submit = (event) => {
        event.preventDefault();
        const n = Number(total);
        const p = Object.fromEntries(DIFFICULTIES.map((d) => [d, Number(pct[d])]));
        const okPct = DIFFICULTIES.every((d) => /^\d{1,3}$/.test(String(pct[d]).trim()) && p[d] <= 100) && p.easy + p.medium + p.hard === 100;
        if (!bankId || !/^\d+$/.test(String(total).trim()) || n < 1 || n > MAX_TOTAL || !okPct) {
            setError(bankId ? q.splitErr : q.setErr.ruleBank);
            return;
        }
        const counts = splitCounts(n, p);
        // Say which level is short here, before the rules exist.
        const short = DIFFICULTIES.find((d) => counts[d] > 0 && bankInfo[bankId] && counts[d] > availableFor({ categoryId, difficulty: d }, bankInfo[bankId].categories));
        if (short) {
            setError(q.splitShort(q.difficulty[short], counts[short], availableFor({ categoryId, difficulty: short }, bankInfo[bankId].categories)));
            return;
        }
        onApply(DIFFICULTIES.filter((d) => counts[d] > 0).map((d) => newRule({ bankId, categoryId, difficulty: d, count: String(counts[d]) })));
    };
    return (
        <Modal
            open
            onClose={onClose}
            title={q.cardSplit}
            size="sm"
            initialFocusRef={ref}
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>
                        {q.cancel}
                    </Button>
                    <Button type="submit" form="es-split-form">
                        {q.splitApply}
                    </Button>
                </>
            }
        >
            <form id="es-split-form" onSubmit={submit} noValidate className="flex flex-col gap-4">
                <Field label={q.ruleBank} required>
                    <Select
                        options={banks}
                        value={bankId}
                        onChange={(v) => {
                            setBankId(v);
                            setCategoryId('');
                            setError(null);
                        }}
                        placeholder={q.setErr.ruleBank}
                    />
                </Field>
                <Field label={q.ruleCategory}>
                    <Select options={[{ value: '', label: q.anyCategory }, ...categories.map((c) => ({ value: String(c.id), label: c.name }))]} value={categoryId} onChange={setCategoryId} />
                </Field>
                <Field label={q.splitTotal} required>
                    <Input
                        ref={ref}
                        inputMode="numeric"
                        value={total}
                        maxLength={3}
                        onChange={(e) => {
                            setTotal(e.target.value);
                            setError(null);
                        }}
                    />
                </Field>
                <div className="grid grid-cols-3 gap-3">
                    {DIFFICULTIES.map((d) => (
                        <Field key={d} label={q[`split${d[0].toUpperCase()}${d.slice(1)}`]}>
                            <Input
                                inputMode="numeric"
                                value={pct[d]}
                                maxLength={3}
                                onChange={(e) => {
                                    setPct({ ...pct, [d]: e.target.value });
                                    setError(null);
                                }}
                            />
                        </Field>
                    ))}
                </div>
                {error ? (
                    <p role="alert" className="m-0 text-body-sm text-danger-ink">
                        {error}
                    </p>
                ) : null}
            </form>
        </Modal>
    );
}

function FixedPicker({ banks, taken, onClose, onAdd }) {
    const [bankId, setBankId] = useState(banks[0]?.value || '');
    const [text, setText] = useState('');
    const [state, setState] = useState({ status: 'loading', items: [] });
    const [picked, setPicked] = useState([]);
    const [tick, setTick] = useState(0);
    const seq = useRef(0);
    useEffect(() => {
        if (!bankId) return undefined;
        seq.current += 1;
        const id = seq.current;
        const timer = setTimeout(() => {
            listQuestions(bankId, { status: 'active', q: text.trim(), pageSize: 50 }).then((res) => {
                if (id !== seq.current) return;
                setState(res.ok ? { status: 'ready', items: res.data?.items || [] } : { status: 'error', items: [], error: res.error?.message });
            });
        }, 250);
        return () => clearTimeout(timer);
    }, [bankId, text, tick]);
    const items = state.items.filter((it) => !taken.includes(String(it.id)));
    const toggle = (item) => setPicked((prev) => (prev.some((p) => p.id === String(item.id)) ? prev.filter((p) => p.id !== String(item.id)) : [...prev, { id: String(item.id), stem: item.stem }]));
    return (
        <Modal
            open
            onClose={onClose}
            title={q.pickerTitle}
            size="lg"
            footer={
                <>
                    <Button variant="secondary" onClick={onClose}>
                        {q.cancel}
                    </Button>
                    <Button disabled={!picked.length} onClick={() => onAdd(picked)}>
                        {q.pickerAdd(picked.length)}
                    </Button>
                </>
            }
        >
            <div className="flex flex-col gap-4">
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
                    <Select
                        aria-label={q.ruleBank}
                        options={banks}
                        value={bankId}
                        onChange={(v) => {
                            setBankId(v);
                            setState({ status: 'loading', items: [] });
                        }}
                    />
                    <Input type="search" leadingIcon={Search} aria-label={q.pickerSearch} placeholder={q.pickerSearch} value={text} maxLength={100} onChange={(e) => setText(e.target.value)} />
                </div>
                <div className="max-h-[50vh] min-h-40 overflow-y-auto rounded-panel border border-line">
                    {state.status === 'loading' ? (
                        <div aria-busy="true" className="flex flex-col gap-2 p-3">
                            {[0, 1, 2, 3].map((i) => (
                                <Skeleton key={i} height={44} className="w-full" rounded="rounded-panel" />
                            ))}
                        </div>
                    ) : state.status === 'error' ? (
                        <ErrorState
                            title={q.questionsError}
                            message={state.error}
                            onRetry={() => {
                                setState({ status: 'loading', items: [] });
                                setTick((n) => n + 1);
                            }}
                        />
                    ) : items.length ? (
                        <ul className="m-0 flex list-none flex-col p-0">
                            {items.map((it) => (
                                <li key={it.id} className="border-b border-line-subtle px-3 py-2.5 last:border-b-0">
                                    <Checkbox
                                        checked={picked.some((p) => p.id === String(it.id))}
                                        onChange={() => toggle(it)}
                                        label={
                                            <span className="flex min-w-0 flex-wrap items-center gap-2">
                                                <span className="min-w-0 flex-1 text-ink [overflow-wrap:anywhere]">{it.stem}</span>
                                                <span className="text-body-sm text-ink-3">{q.type[it.type] || it.type}</span>
                                                <DifficultyPill value={it.difficulty} />
                                            </span>
                                        }
                                    />
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <p className="m-0 px-4 py-10 text-center text-body text-ink-3">{q.pickerEmpty}</p>
                    )}
                </div>
            </div>
        </Modal>
    );
}

/**
 * ชุดข้อสอบ builder: a quiz whose questions are drawn per attempt from the
 * banks (spec §4) — draw rules (bank × category × difficulty × count) plus
 * questions that always appear. A new set is created with POST /quizzes; an
 * existing one saves its rules with PUT /quizzes/:id/rules (its title, pass
 * mark, time and attempts have no edit endpoint yet). Rules lock once anyone
 * has started the quiz.
 */
export default function ExamSetBuilder({ user, setId }) {
    const router = useRouter();
    const toast = useToast();
    const isNew = setId === 'new';
    const [load, setLoad] = useState({ status: isNew ? 'ready' : 'loading', error: null, locked: false });
    const [form, setForm] = useState(emptySet);
    const [saved, setSaved] = useState(() => snapshot(emptySet()));
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const [banks, setBanks] = useState({ status: 'loading', rows: [] });
    const [courses, setCourses] = useState({ status: 'loading', rows: [] });
    const [bankInfo, setBankInfo] = useState({});
    const [dialog, setDialog] = useState(null); // 'split' | 'fixed'
    const asked = useRef(new Set());

    const loadBank = useCallback((bankId) => {
        const key = String(bankId || '');
        if (!key || asked.current.has(key)) return;
        asked.current.add(key);
        getBank(key).then((res) => {
            if (res.ok) setBankInfo((prev) => ({ ...prev, [key]: { categories: res.data?.categories || [], title: res.data?.bank?.title } }));
            else asked.current.delete(key);
        });
    }, []);

    useEffect(() => {
        listBanks('active', { pageSize: 100 }).then((res) => setBanks({ status: res.ok ? 'ready' : 'error', rows: res.data?.items || [] }));
        listCourses().then((res) => setCourses({ status: res.ok ? 'ready' : 'error', rows: res.data?.courses || [] }));
    }, []);

    const fetchQuiz = useCallback(() => {
        if (isNew) return;
        getQuiz(setId).then((res) => {
            if (!res.ok || !res.data?.quiz) {
                setLoad({ status: 'error', error: res.error, locked: false });
                return;
            }
            const next = formFromQuiz(res.data.quiz);
            setForm(next);
            setSaved(snapshot(next));
            setLoad({ status: 'ready', error: null, locked: Boolean(res.data.quiz.locked) });
            // The quiz carries only ids for its fixed questions: fetch their stems.
            next.fixed.forEach((f) =>
                getQuestion(f.id).then((r) => {
                    const stem = r.ok ? r.data?.question?.stem || '' : '';
                    setForm((prev) => ({ ...prev, fixed: prev.fixed.map((x) => (x.id === f.id ? { ...x, stem } : x)) }));
                }),
            );
        });
    }, [isNew, setId]);
    useEffect(() => {
        fetchQuiz();
    }, [fetchQuiz]);
    const retry = () => {
        setLoad({ status: 'loading', error: null, locked: false });
        fetchQuiz();
    };

    useEffect(() => {
        for (const rule of form.rules) if (rule.bankId) loadBank(rule.bankId);
    }, [form.rules, loadBank]);

    const bankOptions = useMemo(() => {
        const opts = banks.rows.map((b) => ({ value: String(b.id), label: b.title }));
        for (const rule of form.rules) if (rule.bankId && !opts.some((o) => o.value === rule.bankId)) opts.push({ value: rule.bankId, label: bankInfo[rule.bankId]?.title || `#${rule.bankId}` });
        return opts;
    }, [banks.rows, form.rules, bankInfo]);

    const patch = (next) => {
        setForm(next);
        if (Object.keys(errors).length) setErrors({});
    };
    const setRule = (key, changes) => patch({ ...form, rules: form.rules.map((r) => (r.key === key ? { ...r, ...changes } : r)) });

    const total = form.fixed.length + form.rules.reduce((s, r) => s + (Number(r.count) || 0), 0);
    const locked = load.locked;

    async function onSave() {
        if (busy) return;
        const found = validateSet(form, { isNew });
        form.rules.forEach((rule, i) => {
            const available = availableFor(rule, bankInfo[rule.bankId]?.categories);
            if (!found[`rule.${i}.count`] && available !== null && Number(rule.count) > available) found[`rule.${i}.count`] = q.setErr.ruleShort(available);
        });
        setErrors(found);
        const keys = Object.keys(found);
        if (keys.length) {
            toast.error(q.toastFix(keys.length));
            document.getElementById(fid(keys[0].startsWith('rule.') ? 'rules' : keys[0]))?.scrollIntoView?.({ block: 'center', behavior: 'smooth' });
            return;
        }
        setBusy(true);
        const rules = rulesPayload(form);
        const res = isNew
            ? await createQuiz({
                  courseId: Number(form.courseId),
                  title: form.title.trim(),
                  passingScore: Number(form.passingScore),
                  ...(form.timeLimitMin ? { timeLimitMin: Number(form.timeLimitMin) } : {}),
                  ...(form.maxAttempts ? { maxAttempts: Number(form.maxAttempts) } : {}),
                  status: form.publish ? 'published' : 'draft',
                  ...rules,
              })
            : await saveQuizRules(setId, rules);
        setBusy(false);
        if (!res.ok) {
            const key = errorKeyOf(res.error?.field);
            if (key) setErrors({ [key]: qbErrorText(res) });
            if (res.error?.code === 'QUIZ_RULES_LOCKED') setLoad((prev) => ({ ...prev, locked: true }));
            toast.error(qbErrorText(res));
            return;
        }
        setSaved(snapshot(form));
        toast.success(isNew ? q.setCreated : q.setSaved);
        if (isNew && res.data?.quiz?.id) router.replace(QB_ROUTES.set(res.data.quiz.id));
    }

    const title = isNew ? q.builderNew : form.title || q.builderEdit;
    const shell = { user, activeHref: QB_ROUTES.banks, title, breadcrumb: <Breadcrumb items={[{ label: q.tabSets, href: QB_ROUTES.sets }]} /> };

    if (load.status !== 'ready') {
        return (
            <AdminShell {...shell}>
                {load.status === 'loading' ? (
                    <div aria-busy="true" className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
                        <Skeleton height={520} className="w-full" rounded="rounded-card" />
                        <Skeleton height={280} className="w-full" rounded="rounded-card" />
                    </div>
                ) : (
                    <div className="rounded-card border border-line bg-surface">
                        <ErrorState title={q.loadSetError} message={load.error?.message} onRetry={load.error?.code === 'QUIZ_NOT_FOUND' ? undefined : retry} />
                        <div className="flex justify-center pb-8">
                            <Link href={QB_ROUTES.sets} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                                {q.backToSets}
                            </Link>
                        </div>
                    </div>
                )}
            </AdminShell>
        );
    }

    const dirty = snapshot(form) !== saved;
    const course = courses.rows.find((c) => String(c.id) === form.courseId);
    const courseTitle = course ? courseLabel(course) : null;
    const ruleErrors = Object.keys(errors).some((k) => k.startsWith('rule.') || k === 'rules' || k === 'total');

    return (
        <AdminShell
            {...shell}
            actions={
                <>
                    <Link href={QB_ROUTES.sets} className={buttonClasses({ variant: 'secondary' })}>
                        {q.cancel}
                    </Link>
                    <Button onClick={onSave} loading={busy} disabled={locked}>
                        {isNew ? q.addSet : q.save}
                    </Button>
                </>
            }
        >
            <UnsavedChangesGuard when={dirty && !busy} />
            {locked ? (
                <div role="status" className="flex items-center gap-3 rounded-card border border-line bg-warn-soft px-5 py-3 text-body text-warn-ink">
                    <Lock aria-hidden="true" size={18} className="shrink-0" />
                    {q.locked}
                </div>
            ) : null}
            <div className="grid grid-cols-1 items-start gap-5 lg:grid-cols-[minmax(0,1fr)_360px]">
                <div className="flex min-w-0 flex-col gap-5">
                    <FormCard title={q.cardSet}>
                        {isNew ? (
                            <>
                                <Field id={fid('courseId')} label={q.course} required error={errors.courseId}>
                                    {courses.status === 'loading' ? (
                                        <Skeleton height={40} className="w-full" rounded="rounded-field" />
                                    ) : (
                                        <Select
                                            options={courses.rows.map((c) => ({ value: String(c.id), label: courseLabel(c) }))}
                                            value={form.courseId}
                                            onChange={(v) => patch({ ...form, courseId: v })}
                                            placeholder={q.pickCourse}
                                        />
                                    )}
                                </Field>
                                <Field id={fid('title')} label={q.setTitle} required error={errors.title}>
                                    <Input value={form.title} maxLength={255} onChange={(e) => patch({ ...form, title: e.target.value })} />
                                </Field>
                                <FieldGrid>
                                    <Field id={fid('passingScore')} label={q.passingScore} required error={errors.passingScore}>
                                        <Input inputMode="decimal" value={form.passingScore} maxLength={5} onChange={(e) => patch({ ...form, passingScore: e.target.value })} />
                                    </Field>
                                    <Field id={fid('timeLimitMin')} label={q.timeLimit} error={errors.timeLimitMin}>
                                        <Input inputMode="numeric" value={form.timeLimitMin} maxLength={4} placeholder={q.unlimited} onChange={(e) => patch({ ...form, timeLimitMin: e.target.value })} />
                                    </Field>
                                    <Field id={fid('maxAttempts')} label={q.maxAttempts} error={errors.maxAttempts}>
                                        <Input inputMode="numeric" value={form.maxAttempts} maxLength={3} placeholder={q.unlimited} onChange={(e) => patch({ ...form, maxAttempts: e.target.value })} />
                                    </Field>
                                </FieldGrid>
                                <Switch checked={form.publish} onCheckedChange={(v) => patch({ ...form, publish: v })} label={q.publishNow} />
                            </>
                        ) : (
                            <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                                {[
                                    [q.course, courseTitle || (courses.status === 'loading' ? '…' : `#${form.courseId}`)],
                                    [q.colStatus, form.publish ? q.setStatus.published : q.setStatus.draft],
                                    [q.passingScore, form.passingScore],
                                    [q.timeLimit, form.timeLimitMin || q.unlimited],
                                    [q.maxAttempts, form.maxAttempts || q.unlimited],
                                ].map(([label, value]) => (
                                    <div key={label} className="flex min-w-0 flex-col gap-0.5">
                                        <dt className="text-body-sm text-ink-3">{label}</dt>
                                        <dd className="m-0 text-body text-ink [overflow-wrap:anywhere]">{value}</dd>
                                    </div>
                                ))}
                            </dl>
                        )}
                    </FormCard>

                    <FormCard
                        id={fid('rules')}
                        title={q.cardRules}
                        invalid={ruleErrors}
                        extra={
                            locked ? null : (
                                <div className="ml-auto flex flex-wrap gap-2">
                                    <Button size="sm" variant="secondary" leadingIcon={Percent} disabled={!bankOptions.length} onClick={() => setDialog('split')}>
                                        {q.splitByDifficulty}
                                    </Button>
                                    <Button
                                        size="sm"
                                        variant="secondary"
                                        leadingIcon={Plus}
                                        disabled={!bankOptions.length || form.rules.length >= 20}
                                        onClick={() => patch({ ...form, rules: [...form.rules, newRule({ bankId: bankOptions.length === 1 ? bankOptions[0].value : '' })] })}
                                    >
                                        {q.addRule}
                                    </Button>
                                </div>
                            )
                        }
                    >
                        {form.rules.length ? (
                            <ol className="m-0 flex list-none flex-col gap-3 p-0">
                                {form.rules.map((rule, i) => {
                                    const categories = bankInfo[rule.bankId]?.categories;
                                    const available = rule.bankId ? availableFor(rule, categories) : null;
                                    const short = available !== null && Number(rule.count) > available;
                                    return (
                                        <li key={rule.key} className="rounded-panel border border-line-subtle bg-subtle p-4 max-sm:p-3">
                                            <div className="mb-3 flex items-center gap-2">
                                                <span className="text-body font-semibold text-ink">{q.ruleTitle(i + 1)}</span>
                                                {available !== null ? <span className={cx('text-body-sm', short ? 'text-danger-ink' : 'text-ink-3')}>{q.ruleAvailable(available)}</span> : null}
                                                {locked ? null : (
                                                    <button
                                                        type="button"
                                                        className={cx(iconBtn, 'ml-auto')}
                                                        aria-label={q.removeRule(i + 1)}
                                                        onClick={() => patch({ ...form, rules: form.rules.filter((r) => r.key !== rule.key) })}
                                                    >
                                                        <X aria-hidden="true" size={18} />
                                                    </button>
                                                )}
                                            </div>
                                            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1.3fr)_minmax(0,1.2fr)_minmax(0,0.9fr)_112px]">
                                                <Field id={fid(`rule.${i}.bankId`)} label={q.ruleBank} required error={errors[`rule.${i}.bankId`]}>
                                                    <Select
                                                        options={bankOptions}
                                                        value={rule.bankId}
                                                        disabled={locked}
                                                        placeholder={q.setErr.ruleBank}
                                                        onChange={(v) => setRule(rule.key, { bankId: v, categoryId: '' })}
                                                    />
                                                </Field>
                                                <Field id={fid(`rule.${i}.categoryId`)} label={q.ruleCategory} error={errors[`rule.${i}.categoryId`]}>
                                                    <Select
                                                        options={[{ value: '', label: q.anyCategory }, ...(categories || []).map((c) => ({ value: String(c.id), label: c.name }))]}
                                                        value={rule.categoryId}
                                                        disabled={locked || !rule.bankId}
                                                        onChange={(v) => setRule(rule.key, { categoryId: v })}
                                                    />
                                                </Field>
                                                <Field id={fid(`rule.${i}.difficulty`)} label={q.ruleDifficulty}>
                                                    <Select
                                                        options={[{ value: '', label: q.anyDifficulty }, ...DIFFICULTIES.map((d) => ({ value: d, label: q.difficulty[d] }))]}
                                                        value={rule.difficulty}
                                                        disabled={locked}
                                                        onChange={(v) => setRule(rule.key, { difficulty: v })}
                                                    />
                                                </Field>
                                                <Field id={fid(`rule.${i}.count`)} label={q.ruleCount} required error={errors[`rule.${i}.count`]}>
                                                    <Input inputMode="numeric" value={rule.count} maxLength={3} disabled={locked} onChange={(e) => setRule(rule.key, { count: e.target.value })} />
                                                </Field>
                                            </div>
                                        </li>
                                    );
                                })}
                            </ol>
                        ) : (
                            <p className="m-0 rounded-panel border border-dashed border-line px-4 py-8 text-center text-body text-ink-3">{q.rulesEmpty}</p>
                        )}
                        {errors.rules || errors.total ? (
                            <p role="alert" className="m-0 text-body-sm text-danger-ink">
                                {errors.rules || errors.total}
                            </p>
                        ) : null}
                    </FormCard>

                    <FormCard
                        id={fid('fixed')}
                        title={q.cardFixed}
                        invalid={Boolean(errors.fixed)}
                        extra={
                            locked ? null : (
                                <Button size="sm" variant="secondary" leadingIcon={Plus} className="ml-auto" disabled={!bankOptions.length || form.fixed.length >= 100} onClick={() => setDialog('fixed')}>
                                    {q.addFixed}
                                </Button>
                            )
                        }
                    >
                        {form.fixed.length ? (
                            <ol className="m-0 flex list-none flex-col p-0">
                                {form.fixed.map((f, i) => (
                                    <li key={f.id} className="flex items-start gap-3 border-b border-line-subtle py-2.5 last:border-b-0">
                                        <span className="mt-0.5 w-6 shrink-0 text-right tabular-nums text-ink-3">{i + 1}.</span>
                                        <span className="min-w-0 flex-1 text-body text-ink [overflow-wrap:anywhere]">{f.stem === null ? <Skeleton height={16} className="mt-1 w-3/4" /> : f.stem || `#${f.id}`}</span>
                                        {locked ? null : (
                                            <button type="button" className={iconBtn} aria-label={q.removeFixed(i + 1)} onClick={() => patch({ ...form, fixed: form.fixed.filter((x) => x.id !== f.id) })}>
                                                <X aria-hidden="true" size={18} />
                                            </button>
                                        )}
                                    </li>
                                ))}
                            </ol>
                        ) : (
                            <p className="m-0 text-body text-ink-3">{q.fixedEmpty}</p>
                        )}
                        {errors.fixed ? <p className="m-0 text-body-sm text-danger-ink">{errors.fixed}</p> : null}
                    </FormCard>
                </div>

                <div className="flex min-w-0 flex-col gap-5 lg:sticky lg:top-24">
                    <FormCard title={q.cardDelivery}>
                        <p className={cx('m-0 text-h4 tabular-nums', total > MAX_TOTAL ? 'text-danger-ink' : 'text-ink')}>{q.totalQuestions(total)}</p>
                        <Switch checked={form.shuffleQuestions} disabled={locked} onCheckedChange={(v) => patch({ ...form, shuffleQuestions: v })} label={q.shuffleQuestions} />
                        <Switch checked={form.shuffleOptions} disabled={locked} onCheckedChange={(v) => patch({ ...form, shuffleOptions: v })} label={q.shuffleOptions} />
                        <RadioGroup label={q.reviewMode} value={form.reviewMode} disabled={locked} onChange={(v) => patch({ ...form, reviewMode: v })} options={REVIEW.map((r) => ({ value: r, label: q.review[r] }))} />
                    </FormCard>
                </div>
            </div>

            {dialog === 'split' ? (
                <SplitDialog
                    banks={bankOptions}
                    bankInfo={bankInfo}
                    loadBank={loadBank}
                    onClose={() => setDialog(null)}
                    onApply={(rules) => {
                        setDialog(null);
                        patch({ ...form, rules: [...form.rules, ...rules].slice(0, 20) });
                    }}
                />
            ) : null}
            {dialog === 'fixed' ? (
                <FixedPicker
                    banks={bankOptions}
                    taken={form.fixed.map((f) => f.id)}
                    onClose={() => setDialog(null)}
                    onAdd={(picked) => {
                        setDialog(null);
                        patch({ ...form, fixed: [...form.fixed, ...picked].slice(0, 100) });
                    }}
                />
            ) : null}
        </AdminShell>
    );
}
