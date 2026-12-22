'use client';

import { useCallback, useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, Button, DateRangePicker, ErrorState, Field, Input, RadioGroup, RichTextEditor, Select, Skeleton, Switch, buttonClasses, useToast } from '@/components/ui';
import { ActionBar, FieldGrid, FormCard } from '@/components/admin/common/FormCard';
import MultiSelect from '@/components/admin/common/MultiSelect';
import UnsavedChangesGuard from '@/components/admin/common/UnsavedChangesGuard';
import CourseHeader from './CourseHeader';
import { createRound, getRound, listExamSets, listGroups, updateRound } from './api';
import { emptyRoundForm, formFromRound, roundFieldError, roundPayload, validateRound } from './model';
import { r } from './strings';

const fid = (key) => `rf-${String(key).replace(/[^a-zA-Z0-9]+/g, '-')}`;

function focusFirst(keys) {
    const order = ['code', 'name', 'detail', 'exam.examSetId', 'exam.timeLimitMin', 'exam.warningTimeMin', 'exam.questionsPerRow', 'exam.passMark', 'exam.attempts', 'regRange', 'learnRange', 'learnFromTime', 'learnToTime', 'maxLearners', 'status', 'visibility', 'approval', 'certificate', 'autoApproveCertificate', 'allowPrint', 'groupIds'];
    const first = order.find((key) => keys.includes(key)) || keys[0];
    if (!first || typeof document === 'undefined') return;
    setTimeout(() => {
        const el = document.getElementById(fid(first)) || document.getElementById(`${fid(first)}-group`);
        el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        const focusable = el?.matches('input,button,textarea') ? el : el?.querySelector('input,button,textarea');
        focusable?.focus({ preventScroll: true });
    }, 60);
}

const thaiError = (res, fallback) => (res.status >= 500 || res.status === 0 || res.status === 401 || res.status === 403 ? res.error?.message : fallback);

function Radios({ keyName, label, value, onChange, options, error, disabled }) {
    return (
        <div id={`${fid(keyName)}-group`} className="min-w-0">
            <RadioGroup name={fid(keyName)} label={label} required value={value || null} onChange={onChange} options={options} error={error} disabled={disabled} orientation="horizontal" />
        </div>
    );
}

/**
 * Add / edit a round (Figma L-B3.4 – L-B3.6). Full page; dates in พ.ศ. through
 * DateRangePicker. An EXAM course also sets the round's exam; its exam set
 * locks once a learner has started (the API answers EXAM_SET_LOCKED).
 */
export default function RoundForm({ user, course, roundId, listHref }) {
    const router = useRouter();
    const toast = useToast();
    const isAdmin = String(user?.role || '').toLowerCase() === 'admin';
    const isExam = course.authoringType === 'EXAM';
    const courseId = String(course.id);

    const [load, setLoad] = useState({ status: roundId ? 'loading' : 'ready', error: null });
    const [form, setForm] = useState(() => emptyRoundForm(course));
    const [saved, setSaved] = useState(() => JSON.stringify(emptyRoundForm(course)));
    const [errors, setErrors] = useState({});
    const [busy, setBusy] = useState(false);
    const [groups, setGroups] = useState({ status: isAdmin ? 'loading' : 'ready', data: [] });
    const [quizzes, setQuizzes] = useState({ status: isExam ? 'loading' : 'ready', data: [] });

    const applyRound = useCallback((res) => {
        if (res.ok && res.data?.round) {
            const next = formFromRound(res.data.round, course);
            setForm(next);
            setSaved(JSON.stringify(next));
            setLoad({ status: 'ready', error: null });
        } else {
            setLoad({ status: 'error', error: res.error });
        }
    }, [course]);
    const fetchRound = useCallback(() => (roundId ? getRound(courseId, roundId).then(applyRound) : Promise.resolve()), [courseId, roundId, applyRound]);
    const reload = useCallback(() => {
        setLoad({ status: 'loading', error: null });
        fetchRound();
    }, [fetchRound]);
    useEffect(() => {
        fetchRound();
    }, [fetchRound]);

    useEffect(() => {
        let cancelled = false;
        // Groups are admin-only (GET /api/groups); an instructor sees the field locked to "ทุกคน".
        if (isAdmin) {
            listGroups().then((res) => {
                if (!cancelled) setGroups({ status: res.ok ? 'ready' : 'error', data: Array.isArray(res.data) ? res.data : [] });
            });
        }
        if (isExam) {
            listExamSets().then((res) => {
                if (!cancelled) setQuizzes({ status: res.ok ? 'ready' : 'error', data: Array.isArray(res.data?.items) ? res.data.items : [] });
            });
        }
        return () => {
            cancelled = true;
        };
    }, [isAdmin, isExam, courseId]);

    const update = useCallback((key, value) => {
        setForm((prev) => (key.startsWith('exam.') ? { ...prev, exam: { ...prev.exam, [key.slice(5)]: value } } : { ...prev, [key]: value }));
        setErrors((prev) => {
            const clears = key === 'regFrom' || key === 'regTo' || key === 'regAnytime' ? 'regRange' : key === 'learnFrom' || key === 'learnTo' || key === 'learnAnytime' ? 'learnRange' : key === 'unlimited' ? 'maxLearners' : key;
            if (!(clears in prev)) return prev;
            const next = { ...prev };
            delete next[clears];
            return next;
        });
    }, []);

    const groupOptions = useMemo(() => {
        const list = groups.data.filter((g) => g.isActive !== false).map((g) => ({ value: String(g.id), label: g.name }));
        for (const id of form.groupIds) if (!list.some((o) => o.value === id)) list.push({ value: id, label: `#${id}` });
        return list;
    }, [groups.data, form.groupIds]);

    const quizOptions = useMemo(() => {
        const list = quizzes.data.map((q) => ({ value: String(q.id), label: q.title }));
        if (form.exam.examSetId && !list.some((o) => o.value === form.exam.examSetId)) list.push({ value: form.exam.examSetId, label: `${r.examSet} #${form.exam.examSetId}` });
        return list;
    }, [quizzes.data, form.exam.examSetId]);

    async function onSave() {
        if (busy) return;
        const errs = validateRound(form, { isExam });
        if (Object.keys(errs).length) {
            setErrors(errs);
            const onlyDates = Object.values(errs).every((m) => m === r.err.dateOrder);
            toast.error(onlyDates ? r.toastDateOrder : r.toastFix(Object.keys(errs).length));
            focusFirst(Object.keys(errs));
            return;
        }
        setBusy(true);
        const payload = roundPayload(form, { isExam });
        const res = roundId ? await updateRound(courseId, roundId, payload) : await createRound(courseId, payload);
        if (!res.ok) {
            setBusy(false);
            const mapped = roundFieldError(res.error);
            if (mapped) {
                setErrors({ [mapped.key]: mapped.message });
                toast.error(mapped.message === r.err.dateOrder ? r.toastDateOrder : r.toastFix(1));
                focusFirst([mapped.key]);
            } else {
                toast.error(thaiError(res, r.failed));
            }
            return;
        }
        setSaved(JSON.stringify(form));
        toast.success(roundId ? r.saved : r.created);
        router.push(listHref);
    }

    const title = roundId ? r.editTitle : r.addTitle;
    const shell = {
        user,
        activeHref: '/admin-dashboard/learn/course',
        title,
        breadcrumb: <Breadcrumb items={[{ label: r.breadcrumbRounds, href: listHref }]} />,
    };
    const header = <CourseHeader code={course.courseCode} title={course.title} type={course.authoringType} showStatus={false} />;

    if (load.status === 'loading') {
        return (
            <AdminShell {...shell}>
                {header}
                <div aria-busy="true" className="flex flex-col gap-5">
                    <Skeleton height={240} className="w-full" rounded="rounded-card" />
                    <Skeleton height={300} className="w-full" rounded="rounded-card" />
                </div>
            </AdminShell>
        );
    }
    if (load.status === 'error') {
        const final = load.error?.code === 'ROUND_NOT_FOUND' || load.error?.code === 'COURSE_FORBIDDEN';
        return (
            <AdminShell {...shell}>
                {header}
                <div className="rounded-card border border-line bg-surface">
                    <ErrorState title={r.loadRoundError} message={load.error?.code === 'ROUND_NOT_FOUND' ? r.roundNotFound : load.error?.message} onRetry={final ? undefined : reload} />
                    {final ? (
                        <div className="flex justify-center pb-8">
                            <Link href={listHref} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                                {r.backToRounds}
                            </Link>
                        </div>
                    ) : null}
                </div>
            </AdminShell>
        );
    }

    const dirty = JSON.stringify(form) !== saved;
    const x = form.exam;
    const examField = (key, label, max) => (
        <Field id={fid(`exam.${key}`)} label={label} required={key !== 'questionsPerRow' && key !== 'attempts'} error={errors[`exam.${key}`]}>
            <Input inputMode="numeric" maxLength={max} value={x[key]} onChange={(e) => update(`exam.${key}`, e.target.value.replace(/[^\d.]/g, ''))} className="tabular-nums" />
        </Field>
    );

    return (
        <AdminShell {...shell}>
            <UnsavedChangesGuard when={dirty && !busy} />
            {header}

            <FormCard title={r.cardInfo}>
                <FieldGrid>
                    <Field id={fid('code')} label={r.code} required error={errors.code}>
                        <Input value={form.code} maxLength={100} autoComplete="off" onChange={(e) => update('code', e.target.value)} />
                    </Field>
                    <Field id={fid('name')} label={r.name} required error={errors.name}>
                        <Input value={form.name} maxLength={255} onChange={(e) => update('name', e.target.value)} />
                    </Field>
                </FieldGrid>
                <Field id={fid('detail')} label={r.detail} required error={errors.detail}>
                    <RichTextEditor value={form.detail} onChange={(value) => update('detail', value)} rows={4} maxLength={100_000} />
                </Field>
            </FormCard>

            {isExam ? (
                <FormCard title={r.cardExam}>
                    <Field id={fid('exam.examSetId')} label={r.examSet} required error={errors['exam.examSetId']}>
                        {quizzes.status === 'loading' ? (
                            <Skeleton height={40} className="w-full" rounded="rounded-control" />
                        ) : (
                            <Select options={quizOptions} value={x.examSetId} onChange={(v) => update('exam.examSetId', v)} placeholder={quizOptions.length ? r.examSetPlaceholder : r.examSetNone} />
                        )}
                    </Field>
                    <FieldGrid cols={4}>
                        {examField('timeLimitMin', r.timeLimit, 4)}
                        {examField('warningTimeMin', r.warningTime, 4)}
                        {examField('questionsPerRow', r.questionsPerRow, 2)}
                        {examField('passMark', r.passMark, 5)}
                    </FieldGrid>
                    <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                        <Switch checked={x.showAnswers} onCheckedChange={(v) => update('exam.showAnswers', v)} label={r.showAnswers} />
                        <Switch checked={x.shuffleQuestions} onCheckedChange={(v) => update('exam.shuffleQuestions', v)} label={r.shuffleQuestions} />
                        <Switch checked={x.showFeedback} onCheckedChange={(v) => update('exam.showFeedback', v)} label={r.showFeedback} />
                        <Switch checked={x.shuffleAnswers} onCheckedChange={(v) => update('exam.shuffleAnswers', v)} label={r.shuffleAnswers} />
                    </div>
                </FormCard>
            ) : null}

            <FormCard title={r.cardPeriods}>
                <h3 className="m-0 text-body font-semibold text-ink">{r.regPeriod}</h3>
                <Switch checked={form.regAnytime} onCheckedChange={(on) => update('regAnytime', on)} label={r.regAnytimeToggle} />
                <Field id={fid('regRange')} label={r.regRange} disabled={form.regAnytime} error={errors.regRange}>
                    <DateRangePicker
                        value={{ from: form.regAnytime ? null : form.regFrom, to: form.regAnytime ? null : form.regTo }}
                        onChange={(range) => {
                            update('regFrom', range?.from || null);
                            update('regTo', range?.to || null);
                        }}
                        placeholder={r.unlimited}
                        presets={false}
                    />
                </Field>
                <hr className="m-0 border-0 border-t border-line-subtle" />
                <h3 className="m-0 text-body font-semibold text-ink">{r.learnPeriod}</h3>
                <Switch checked={form.learnAnytime} onCheckedChange={(on) => update('learnAnytime', on)} label={r.learnAnytimeToggle} />
                <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_120px_120px]">
                    <Field id={fid('learnRange')} label={r.learnRange} disabled={form.learnAnytime} error={errors.learnRange}>
                        <DateRangePicker
                            value={{ from: form.learnAnytime ? null : form.learnFrom, to: form.learnAnytime ? null : form.learnTo }}
                            onChange={(range) => {
                                update('learnFrom', range?.from || null);
                                update('learnTo', range?.to || null);
                            }}
                            placeholder={r.unlimited}
                            presets={false}
                        />
                    </Field>
                    <Field id={fid('learnFromTime')} label={r.startTime} disabled={form.learnAnytime} error={errors.learnFromTime}>
                        <Input inputMode="numeric" placeholder="09:00" maxLength={5} value={form.learnAnytime ? '' : form.learnFromTime} onChange={(e) => update('learnFromTime', e.target.value.replace(/[^\d:]/g, ''))} className="tabular-nums" />
                    </Field>
                    <Field id={fid('learnToTime')} label={r.endTime} disabled={form.learnAnytime} error={errors.learnToTime}>
                        <Input inputMode="numeric" placeholder="17:00" maxLength={5} value={form.learnAnytime ? '' : form.learnToTime} onChange={(e) => update('learnToTime', e.target.value.replace(/[^\d:]/g, ''))} className="tabular-nums" />
                    </Field>
                </div>
                <hr className="m-0 border-0 border-t border-line-subtle" />
                <div className="grid grid-cols-1 items-end gap-4 sm:grid-cols-[auto_minmax(0,1fr)]">
                    <div className="sm:pb-2.5">
                        <Switch checked={form.unlimited} onCheckedChange={(on) => update('unlimited', on)} label={r.unlimitedLearners} />
                    </div>
                    <Field id={fid('maxLearners')} label={r.maxLearners} disabled={form.unlimited} required={!form.unlimited} error={errors.maxLearners}>
                        <Input inputMode="numeric" maxLength={7} value={form.unlimited ? '' : form.maxLearners} placeholder={form.unlimited ? r.unlimited : undefined} onChange={(e) => update('maxLearners', e.target.value.replace(/\D/g, ''))} className="tabular-nums" />
                    </Field>
                </div>
            </FormCard>

            <FormCard title={r.cardPublishing} invalid={['status', 'visibility', 'approval', 'certificate'].some((k) => errors[k])}>
                <div className="grid grid-cols-1 gap-x-6 gap-y-5 sm:grid-cols-2">
                    <Radios keyName="status" label={r.pubStatus} value={form.status} onChange={(v) => update('status', v)} error={errors.status} options={[{ value: 'active', label: r.optActive }, { value: 'inactive', label: r.optInactive }]} />
                    <Radios keyName="visibility" label={r.pubVisibility} value={form.visibility} onChange={(v) => update('visibility', v)} error={errors.visibility} options={[{ value: 'public', label: r.optPublic }, { value: 'hidden', label: r.optHidden }]} />
                    <Radios keyName="approval" label={r.pubApproval} value={form.approval} onChange={(v) => update('approval', v)} error={errors.approval} options={[{ value: 'auto', label: r.optAuto }, { value: 'admin', label: r.optAdmin }]} />
                    <Radios keyName="certificate" label={r.pubCertificate} value={isExam ? 'none' : form.certificate} disabled={isExam} onChange={(v) => update('certificate', v)} error={errors.certificate} options={[{ value: 'issue', label: r.optIssue }, { value: 'none', label: r.optNone }]} />
                </div>
                {!isExam && form.certificate === 'issue' ? (
                    <div className="grid grid-cols-1 gap-x-6 gap-y-5 rounded-panel border border-line bg-subtle p-4 sm:grid-cols-2">
                        <Radios keyName="autoApproveCertificate" label={r.certApproval} value={form.autoApproveCertificate} onChange={(v) => update('autoApproveCertificate', v)} error={errors.autoApproveCertificate} options={[{ value: 'true', label: r.optAuto }, { value: 'false', label: r.optAdmin }]} />
                        <Radios keyName="allowPrint" label={r.certPrint} value={form.allowPrint} onChange={(v) => update('allowPrint', v)} error={errors.allowPrint} options={[{ value: 'true', label: r.optAllow }, { value: 'false', label: r.optDeny }]} />
                    </div>
                ) : null}
                <Field id={fid('groupIds')} label={r.groups} error={errors.groupIds} disabled={!isAdmin}>
                    <MultiSelect options={groupOptions} value={form.groupIds} onChange={(v) => update('groupIds', v)} placeholder={r.groupsPlaceholder} max={200} />
                </Field>
            </FormCard>

            <ActionBar
                start={
                    <Link href={listHref} className={buttonClasses({ variant: 'ghost' })}>
                        {r.cancel}
                    </Link>
                }
                end={
                    <Button onClick={onSave} loading={busy}>
                        {roundId ? r.save : r.saveNew}
                    </Button>
                }
            />
        </AdminShell>
    );
}
