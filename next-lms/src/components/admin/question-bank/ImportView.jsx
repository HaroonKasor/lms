'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { CircleCheck, CircleX, Download, FileSpreadsheet, FolderPlus, Rows3, Upload } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Breadcrumb, Button, ConfirmDialog, DataTable, Dropzone, Pagination, StatusPill, Stepper, buttonClasses, useToast } from '@/components/ui';
import { FormCard } from '@/components/admin/common/FormCard';
import { QB_ROUTES, downloadCsv, getBank, importQuestions, templatePath } from './api';
import { qbErrorText } from './model';
import { q } from './strings';

const PAGE_SIZE = 25;
const MAX_BYTES = 1024 * 1024;

function Tile({ icon: Icon, value, label, tone }) {
    return (
        <div className="flex min-w-0 items-center gap-3 rounded-card border border-line bg-surface p-4">
            <span aria-hidden="true" className={`inline-flex size-10 shrink-0 items-center justify-center rounded-panel ${tone}`}>
                <Icon size={20} />
            </span>
            <span className="flex min-w-0 flex-col">
                <span className="text-h3 tabular-nums text-ink">{Number(value).toLocaleString('th-TH')}</span>
                <span className="text-body-sm text-ink-2">{label}</span>
            </span>
        </div>
    );
}

/**
 * Import questions from CSV (spec §5 import): upload → dry run with a report
 * per row → import all rows in one go (any error imports nothing). Unknown
 * categories are created. The column guide fills the page like the user
 * CSV import (Figma U4a).
 */
export default function ImportView({ user, bankId }) {
    const toast = useToast();
    const [bank, setBank] = useState(null);
    const [file, setFile] = useState(null);
    const [error, setError] = useState(null);
    const [report, setReport] = useState(null); // dry-run result
    const [result, setResult] = useState(null);
    const [busy, setBusy] = useState(false);
    const [confirm, setConfirm] = useState(false);
    const [page, setPage] = useState(1);

    useEffect(() => {
        let cancelled = false;
        getBank(bankId).then((res) => {
            if (!cancelled && res.ok) setBank(res.data?.bank || null);
        });
        return () => {
            cancelled = true;
        };
    }, [bankId]);

    async function check() {
        if (!file) {
            setError(q.importFile);
            return;
        }
        if (busy) return;
        setBusy(true);
        const res = await importQuestions(bankId, file, { dryRun: true });
        setBusy(false);
        if (!res.ok) {
            setError(qbErrorText(res));
            return;
        }
        setReport(res.data);
        setPage(1);
    }

    async function run() {
        if (busy) return;
        setBusy(true);
        const res = await importQuestions(bankId, file, { dryRun: false });
        setBusy(false);
        setConfirm(false);
        if (!res.ok) {
            // 422 IMPORT_HAS_ERRORS carries the same report: show it instead of a bare error.
            if (res.data?.rows) setReport({ ...res.data, dryRun: true });
            toast.error(qbErrorText(res));
            return;
        }
        setResult(res.data);
        toast.success(q.imported(res.data?.imported || 0));
    }

    const restart = () => {
        setFile(null);
        setReport(null);
        setResult(null);
        setError(null);
    };

    const step = result ? 3 : report ? 2 : 1;
    const steps = q.importSteps.map((label, i) => ({ id: i + 1, label, status: i + 1 < step ? 'done' : i + 1 === step ? 'current' : 'upcoming' }));
    const totals = report?.totals || { rows: 0, valid: 0, errors: 0, newCategories: 0 };
    const rows = report?.rows || [];
    const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

    return (
        <AdminShell
            user={user}
            activeHref={QB_ROUTES.banks}
            title={q.importTitle}
            breadcrumb={<Breadcrumb items={[{ label: bank?.title || q.title, href: QB_ROUTES.bank(bankId) }]} />}
            actions={
                <Button
                    variant="secondary"
                    leadingIcon={Download}
                    onClick={async () => {
                        if (!(await downloadCsv(templatePath(bankId), 'question-bank-template.csv'))) toast.error(q.exportFailed);
                    }}
                >
                    {q.downloadTemplate}
                </Button>
            }
        >
            <Stepper label={q.importStepsLabel} steps={steps} />

            {step === 1 ? (
                <>
                    <FormCard title={q.importFile}>
                        <Dropzone
                            label={q.importFile}
                            labelHidden
                            accept=".csv,text/csv"
                            acceptLabel="CSV"
                            maxSize={MAX_BYTES}
                            limitText={q.importLimit}
                            file={file}
                            error={error}
                            onFileChange={(f) => {
                                setFile(f);
                                setError(null);
                            }}
                        />
                        <div className="flex justify-end">
                            <Button leadingIcon={Upload} onClick={check} loading={busy} disabled={!file}>
                                {q.check}
                            </Button>
                        </div>
                    </FormCard>
                    <FormCard title={q.importColumns} bodyClassName="!p-0">
                        <div className="overflow-x-auto">
                            <table className="w-full min-w-[560px] border-collapse text-left text-body">
                                <thead>
                                    <tr className="border-b border-line-subtle bg-subtle text-body-sm text-ink-3">
                                        {q.columnsHead.map((h) => (
                                            <th key={h} scope="col" className="px-6 py-2.5 font-semibold max-sm:px-4">
                                                {h}
                                            </th>
                                        ))}
                                    </tr>
                                </thead>
                                <tbody>
                                    {q.columns.map(([col, need, accepts]) => (
                                        <tr key={col} className="border-b border-line-subtle last:border-b-0">
                                            <td className="px-6 py-3 font-code text-body-sm text-ink max-sm:px-4">{col}</td>
                                            <td className="px-6 py-3 text-ink-2 max-sm:px-4">{need}</td>
                                            <td className="px-6 py-3 text-ink max-sm:px-4">{accepts}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                        </div>
                    </FormCard>
                </>
            ) : null}

            {step === 2 ? (
                <>
                    <div className="flex flex-wrap items-center gap-3 rounded-card border border-line bg-surface px-5 py-3">
                        <FileSpreadsheet aria-hidden="true" size={22} className="shrink-0 text-ink-icon" />
                        <span className="min-w-0 flex-1 font-medium text-ink [overflow-wrap:anywhere]">{file?.name}</span>
                        <Button size="sm" variant="secondary" onClick={restart}>
                            {q.newFile}
                        </Button>
                    </div>
                    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
                        <Tile icon={Rows3} value={totals.rows} label={q.tileRows} tone="bg-muted text-ink-2" />
                        <Tile icon={CircleCheck} value={totals.valid} label={q.tileValid} tone="bg-success-soft text-success" />
                        <Tile icon={CircleX} value={totals.errors} label={q.tileErrors} tone="bg-danger-soft text-danger" />
                        <Tile icon={FolderPlus} value={totals.newCategories ?? (report?.newCategories || []).length} label={q.tileNewCategories} tone="bg-brand-soft text-brand" />
                    </div>
                    <DataTable
                        label={q.reportTable}
                        columns={[
                            { key: 'line', header: q.colLine, width: '8%', cell: (row) => <span className="tabular-nums">{row.line}</span> },
                            { key: 'stem', header: q.colStem, role: 'primary', width: '34%', cell: (row) => <span className="line-clamp-2 text-ink [overflow-wrap:anywhere]">{row.stem || '—'}</span> },
                            { key: 'category', header: q.category, width: '16%', cell: (row) => row.category || '—' },
                            {
                                key: 'result',
                                header: q.colResult,
                                role: 'status',
                                width: '14%',
                                cell: (row) => (row.status === 'READY' ? <StatusPill tone="success">{q.ready}</StatusPill> : <StatusPill tone="danger">{q.rowError}</StatusPill>),
                            },
                            {
                                key: 'note',
                                header: q.colNote,
                                width: '28%',
                                cell: (row) => <span className={row.messages?.length ? 'text-danger-ink' : 'text-ink-3'}>{(row.messages || []).map((m) => m.message).join(' · ') || '—'}</span>,
                            },
                        ]}
                        rows={shown}
                        getRowId={(row) => String(row.line)}
                        rowLabel={(row) => String(row.line)}
                        footer={rows.length ? <Pagination page={page} pageSize={PAGE_SIZE} total={rows.length} unit={q.colLine} onPageChange={setPage} /> : null}
                    />
                    <div className="flex flex-wrap items-center justify-end gap-3">
                        {totals.errors ? <span className="text-body-sm text-danger-ink">{q.importFixFirst}</span> : null}
                        <Button variant="secondary" onClick={restart}>
                            {q.newFile}
                        </Button>
                        <Button leadingIcon={Upload} disabled={Boolean(totals.errors) || !totals.valid} onClick={() => setConfirm(true)}>
                            {q.importNow(totals.valid)}
                        </Button>
                    </div>
                </>
            ) : null}

            {step === 3 ? (
                <FormCard>
                    <div className="flex items-center gap-3">
                        <span className="inline-flex size-10 items-center justify-center rounded-pill bg-success-soft text-success">
                            <CircleCheck aria-hidden="true" size={22} />
                        </span>
                        <h2 className="m-0 text-h4 text-ink">{q.imported(result?.imported || 0)}</h2>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <Link href={QB_ROUTES.bank(bankId)} className={buttonClasses({ variant: 'primary' })}>
                            {q.backToBank}
                        </Link>
                        <Button variant="secondary" onClick={restart}>
                            {q.newFile}
                        </Button>
                    </div>
                </FormCard>
            ) : null}

            <ConfirmDialog
                open={confirm}
                icon={Upload}
                title={q.importConfirmTitle(totals.valid)}
                details={[
                    { label: q.detailFile, value: file?.name || '' },
                    { label: q.detailBankName, value: bank?.title || '' },
                    { label: q.detailRows, value: q.count(totals.valid) },
                    ...((report?.newCategories || []).length ? [{ label: q.detailNewCategories, value: report.newCategories.join(', ') }] : []),
                ]}
                warning={q.importConfirmWarn}
                confirmLabel={q.importNow(totals.valid)}
                cancelLabel={q.cancel}
                loading={busy}
                onCancel={() => !busy && setConfirm(false)}
                onConfirm={run}
            />
        </AdminShell>
    );
}
