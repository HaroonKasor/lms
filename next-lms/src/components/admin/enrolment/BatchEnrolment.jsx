'use client';

import { useMemo, useState } from 'react';
import Link from 'next/link';
import { CircleCheck, CircleX, Copy, Download, FileSpreadsheet, TriangleAlert, Users } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, ConfirmDialog, DataTable, Dropzone, Field, Pagination, Select, StatusPill, Stepper, buttonClasses } from '@/components/ui';
import { batchEnrolRound } from '@/components/admin/rounds/api';
import { FormCard } from '@/components/admin/common/FormCard';
import { BATCH_MAX_BYTES, BATCH_MAX_ROWS, batchRowFailure, downloadText, enrolFailure, mergeDryRun, parseBatchCsv, toCsv } from './model';
import { e } from './strings';
import { roundLabel, useCoursePicker } from './useCoursePicker';

const PAGE_SIZE = 25;
const RESULT_META = {
    ok: { tone: 'success', icon: CircleCheck, label: e.tileOk },
    blocked: { tone: 'danger', icon: CircleX, label: e.tileInvalid },
    duplicate: { tone: 'warning', icon: Copy, label: e.tileDuplicate },
    empty: { tone: 'danger', icon: CircleX, label: e.tileInvalid },
    invalid: { tone: 'danger', icon: CircleX, label: e.tileInvalid },
};

function Tile({ value, label, tone, icon }) {
    return (
        <div className="flex min-w-0 flex-col gap-1 rounded-card border border-line bg-surface p-4 shadow-elev-xs">
            <span className="text-stat text-ink tabular-nums">{value.toLocaleString('th-TH')}</span>
            <span className="text-body-sm text-ink-2">{label}</span>
            {tone ? (
                <StatusPill tone={tone} icon={icon} className="mt-1 self-start">
                    {label}
                </StatusPill>
            ) : null}
        </div>
    );
}

/**
 * ลงทะเบียนแบบกลุ่ม (Figma L-F1 – L-F4), admin only: course + round + CSV of
 * usernames → file check → confirm → summary with the failed rows as CSV.
 * "ตรวจไฟล์" runs the round batch API with dryRun (every round rule, nothing
 * saved), so the check already shows who would fail; the confirm then sends
 * the same list once for real.
 */
export default function BatchEnrolment({ user }) {
    const { courses, courseId, setCourseId, course, rounds } = useCoursePicker('', { autoSelect: false }); // course + round both chosen explicitly (feature map #2)
    const [roundId, setRoundId] = useState('');
    const [file, setFile] = useState(null);
    const [fileError, setFileError] = useState(null);
    const [errors, setErrors] = useState({});
    const [rows, setRows] = useState(null);
    const [step, setStep] = useState(1);
    const [page, setPage] = useState(1);
    const [confirm, setConfirm] = useState(false);
    const [busy, setBusy] = useState(false);
    const [results, setResults] = useState(null);

    const round = rounds.data.find((x) => String(x.id) === roundId) || null;
    const counts = useMemo(() => {
        const c = { ok: 0, duplicate: 0, invalid: 0 };
        for (const row of rows || []) {
            if (row.result === 'ok') c.ok += 1;
            else if (row.result === 'duplicate') c.duplicate += 1;
            else c.invalid += 1;
        }
        // Rows the dry run refused count as invalid; they are listed with the Thai reason.
        return c;
    }, [rows]);

    async function check() {
        const errs = {};
        if (!courseId) errs.course = e.needCourse;
        if (!roundId) errs.round = e.needRound;
        if (!file) errs.file = e.needFile;
        setErrors(errs);
        if (Object.keys(errs).length) return;
        if (file.size > BATCH_MAX_BYTES) return setFileError(e.fileErrorSize);
        const text = await file.text();
        const parsed = parseBatchCsv(text);
        if (parsed.length === 0) return setFileError(e.fileErrorEmpty);
        if (parsed.length > BATCH_MAX_ROWS) return setFileError(e.fileErrorRows(BATCH_MAX_ROWS));
        setFileError(null);
        const keys = parsed.filter((row) => row.result === 'ok').map((row) => row.username);
        let checked = parsed;
        if (keys.length) {
            setBusy(true);
            const res = await batchEnrolRound({ courseId: Number(courseId), cohortId: Number(roundId), userKeys: keys, dryRun: true });
            setBusy(false);
            if (!res.ok) return setFileError(enrolFailure(res));
            checked = mergeDryRun(parsed, res.data?.rows || []);
        }
        setRows(checked);
        setPage(1);
        setStep(2);
        return undefined;
    }

    function restart() {
        setFile(null);
        setRows(null);
        setResults(null);
        setStep(1);
    }

    async function enrol() {
        if (busy) return;
        const ready = rows.filter((row) => row.result === 'ok');
        setBusy(true);
        const res = await batchEnrolRound({ courseId: Number(courseId), cohortId: Number(roundId), userKeys: ready.map((row) => row.username), dryRun: false });
        setBusy(false);
        const byKey = new Map((res.ok ? res.data?.rows || [] : []).map((row) => [row.key, row]));
        const out = ready.map((row) => {
            if (!res.ok) return { ...row, ok: false, reason: enrolFailure(res) };
            const result = byKey.get(row.username);
            return result && result.result !== 'error' ? { ...row, ok: true, reason: '' } : { ...row, ok: false, reason: batchRowFailure(result) };
        });
        const skippedInFile = rows.filter((row) => row.result !== 'ok').map((row) => ({ ...row, ok: false, reason: row.note }));
        setResults({ done: out.filter((x) => x.ok).length, failed: [...skippedInFile, ...out.filter((x) => !x.ok)].sort((a, b) => a.rowNo - b.rowNo), total: rows.length });
        setConfirm(false);
        setStep(4);
    }

    const steps = e.steps.map((label, i) => ({ id: i + 1, label, status: i + 1 < step ? 'done' : i + 1 === step ? 'current' : 'upcoming' }));
    const pageRows = (rows || []).slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
    const columns = [
        { key: 'rowNo', header: e.colRow, width: '10%', cell: (row) => <span className="tabular-nums text-ink">{row.rowNo}</span> },
        { key: 'username', header: e.colUsername, role: 'primary', width: '34%', cell: (row) => <span className="font-code text-body-sm text-ink [overflow-wrap:anywhere]">{row.username || '—'}</span> },
        {
            key: 'result',
            header: e.colResult,
            role: 'status',
            width: '18%',
            cell: (row) => {
                const meta = RESULT_META[row.result];
                return (
                    <StatusPill tone={meta.tone} icon={meta.icon}>
                        {meta.label}
                    </StatusPill>
                );
            },
        },
        { key: 'note', header: e.colNote, width: '38%', cell: (row) => <span className={row.result === 'ok' ? 'text-ink-3' : 'text-danger-ink'}>{row.note || '—'}</span> },
    ];

    return (
        <AdminShell
            user={user}
            title={e.batchTitle}
            actions={
                <Button variant="secondary" leadingIcon={Download} onClick={() => downloadText('batch-enrollment-template.csv', toCsv([['username']]))}>
                    {e.template}
                </Button>
            }
        >
            <Stepper label={e.stepsLabel} steps={steps} />

            {step === 1 ? (
                <>
                <FormCard title={e.fileCard}>
                    <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <Field label={e.course} required error={errors.course}>
                            <Select options={courses.data.map((c) => ({ value: String(c.id), label: c.title }))} value={courseId} onChange={(v) => { setCourseId(v); setRoundId(''); }} placeholder={courses.status === 'error' ? e.coursesError : e.pickCourse} />
                        </Field>
                        <Field label={e.round} required error={errors.round}>
                            <Select options={rounds.data.map((x) => ({ value: String(x.id), label: roundLabel(x) }))} value={roundId} onChange={setRoundId} placeholder={e.needRound} />
                        </Field>
                    </div>
                    <div className="flex flex-col gap-1.5">
                        <span className="text-body-sm font-medium text-ink">{e.file}</span>
                        <Dropzone
                            accept=".csv,text/csv"
                            acceptLabel={e.fileAccept}
                            maxSize={BATCH_MAX_BYTES}
                            limitText={e.fileLimit}
                            file={file}
                            error={fileError || errors.file}
                            onFileChange={(f) => {
                                setFile(f);
                                setFileError(null);
                                setErrors((p) => ({ ...p, file: undefined }));
                            }}
                        />
                    </div>
                    <div className="flex justify-end">
                        <Button onClick={check} loading={busy}>
                            {e.check}
                        </Button>
                    </div>
                </FormCard>
                {/* Column guide, as on the user CSV import (Figma U4a): the page fills the content width. */}
                <FormCard title={e.columnsCard} bodyClassName="!p-0">
                    <div className="overflow-x-auto">
                        <table className="w-full min-w-[560px] border-collapse text-left text-body">
                            <thead>
                                <tr className="border-b border-line-subtle bg-subtle text-caption text-ink-3">
                                    {e.columnsHead.map((h) => (
                                        <th key={h} scope="col" className="px-6 py-2.5 font-medium max-sm:px-4">
                                            {h}
                                        </th>
                                    ))}
                                </tr>
                            </thead>
                            <tbody>
                                <tr>
                                    <td className="px-6 py-3 font-code text-body-sm text-ink max-sm:px-4">username</td>
                                    <td className="px-6 py-3 text-ink-2 max-sm:px-4">{e.columnRequired}</td>
                                    <td className="px-6 py-3 text-ink max-sm:px-4">{e.columnAccepts}</td>
                                    <td className="px-6 py-3 font-code text-body-sm text-ink-2 max-sm:px-4">somchai.j</td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </FormCard>
                </>
            ) : null}

            {step === 2 || step === 3 ? (
                <>
                    <div className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface px-5 py-3 shadow-elev-xs">
                        <FileSpreadsheet aria-hidden="true" size={22} className="shrink-0 text-ink-icon" />
                        <span className="text-body font-medium text-ink [overflow-wrap:anywhere]">{file?.name}</span>
                        <span className="min-w-0 flex-1 text-body-sm text-ink-2">{e.fileInfo(course?.title || '', roundLabel(round), rows.length)}</span>
                        <Button size="sm" variant="secondary" onClick={restart}>
                            {e.newFile}
                        </Button>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <Tile value={counts.ok} label={e.tileOk} tone="success" icon={CircleCheck} />
                        <Tile value={counts.duplicate} label={e.tileDuplicate} tone="warning" icon={Copy} />
                        <Tile value={counts.invalid} label={e.tileInvalid} tone="danger" icon={CircleX} />
                    </div>
                    <DataTable
                        label={e.checkTable}
                        columns={columns}
                        rows={pageRows}
                        getRowId={(row) => String(row.rowNo)}
                        rowLabel={(row) => row.username}
                        footer={<Pagination page={page} pageSize={PAGE_SIZE} total={rows.length} unit={e.rowsUnit} onPageChange={setPage} />}
                    />
                    <div className="flex flex-wrap justify-end gap-3">
                        <Button variant="secondary" onClick={restart}>
                            {e.newFile}
                        </Button>
                        <Button leadingIcon={Users} disabled={counts.ok === 0} onClick={() => { setConfirm(true); setStep(3); }}>
                            {e.enrolN(counts.ok)}
                        </Button>
                    </div>
                </>
            ) : null}

            {step === 4 && results ? (
                <FormCard>
                    <div className="flex items-center gap-3">
                        <span className="inline-flex size-10 items-center justify-center rounded-pill bg-success-soft text-success">
                            <CircleCheck aria-hidden="true" size={22} />
                        </span>
                        <h2 className="m-0 text-h4 text-ink">{e.resultTitle(results.done)}</h2>
                    </div>
                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                        <Tile value={results.done} label={e.tileEnrolled} />
                        <Tile value={results.failed.length} label={e.tileSkipped} />
                        <Tile value={results.total} label={e.tileTotal} />
                    </div>
                    {results.failed.length ? (
                        <div className="flex items-start gap-2.5 rounded-panel border border-warn bg-warn-soft p-3 text-body-sm text-ink">
                            <TriangleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-warn-icon" />
                            <p className="m-0">{e.resultWarn(results.failed.length)}</p>
                        </div>
                    ) : null}
                    <div className="flex flex-wrap gap-2">
                        {results.failed.length ? (
                            <Button
                                variant="secondary"
                                leadingIcon={Download}
                                onClick={() => downloadText('batch-enrollment-failed.csv', toCsv([e.failedCsvHeader, ...results.failed.map((x) => [x.rowNo, x.username, x.reason])]))}
                            >
                                {e.downloadFailed(results.failed.length)}
                            </Button>
                        ) : null}
                        <Link href="/admin-dashboard/learn/enrollment" className={buttonClasses({ variant: 'primary' })}>
                            {e.goEnrol}
                        </Link>
                    </div>
                </FormCard>
            ) : null}

            <ConfirmDialog
                open={confirm}
                icon={Users}
                title={e.confirmTitle(counts.ok)}
                details={[
                    { label: e.confirmFile, value: file?.name || '' },
                    { label: e.confirmCourse, value: course?.title || '' },
                    { label: e.confirmRound, value: roundLabel(round) },
                    { label: e.confirmCount, value: e.people(counts.ok) },
                    ...(rows && rows.length - counts.ok ? [{ label: e.confirmSkip, value: `${rows.length - counts.ok} ${e.rowsUnit}` }] : []),
                ]}
                warning={e.confirmWarn}
                loading={busy}
                confirmLabel={e.enrolN(counts.ok)}
                onCancel={() => {
                    if (busy) return;
                    setConfirm(false);
                    setStep(2);
                }}
                onConfirm={enrol}
            />
        </AdminShell>
    );
}
