'use client';

import { useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { CircleAlert, CircleCheck, Download, FileText, TriangleAlert, Upload, Users } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import {
    Breadcrumb,
    Button,
    ConfirmDialog,
    Dropzone,
    Pagination,
    Stepper,
    Switch,
    Tab,
    TabList,
    Tabs,
    buttonClasses,
    cx,
    useToast,
} from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { ROUTES, confirmImport, previewImport } from './api';
import { filterPreview, previewTotals, rowMessage } from './rows';
import { u } from './strings';

const MAX_BYTES = 2 * 1024 * 1024;
const ROWS_PER_PAGE = 50;
const STEP_IDS = ['upload', 'review', 'confirm', 'done'];

function stepsFor(step) {
    const at = STEP_IDS.indexOf(step);
    return STEP_IDS.map((id, index) => ({
        id,
        label: u.steps[index],
        status: step === 'done' || index < at ? 'done' : index === at ? 'current' : 'upcoming',
    }));
}

function Card({ title, extra, children, className }) {
    return (
        <section className={cx('min-w-0 overflow-hidden rounded-card border border-line bg-surface shadow-elev-xs', className)}>
            {title ? (
                <div className="flex min-h-14 flex-wrap items-center justify-between gap-3 border-b border-line-subtle px-6 py-3 max-sm:px-4">
                    <h2 className="m-0 text-body-lg font-medium text-ink">{title}</h2>
                    {extra}
                </div>
            ) : null}
            {children}
        </section>
    );
}

function Count({ tone, icon: Icon, children }) {
    const tones = {
        success: 'bg-success-soft text-success-ink',
        warning: 'bg-warn-soft text-warn-ink',
        danger: 'bg-danger-soft text-danger-ink',
    };
    return (
        <span className={cx('inline-flex h-6 items-center gap-1 rounded-pill pl-1.5 pr-2 text-caption font-medium whitespace-nowrap', tones[tone])}>
            <Icon aria-hidden="true" size={14} className="shrink-0" />
            {children}
        </span>
    );
}

const GRID = 'md:grid-cols-[3rem_minmax(0,1.4fr)_minmax(0,1.1fr)_minmax(0,2.3fr)_minmax(0,0.9fr)_minmax(0,0.8fr)_minmax(0,1.8fr)]';

/** The checked rows: error rows tinted red with the reason, warnings amber. Cards under 768px. */
function PreviewList({ rows }) {
    return (
        <ul aria-label={u.previewLabel} className="m-0 list-none p-0">
            <li aria-hidden="true" className={cx('hidden gap-3 bg-subtle px-6 py-2.5 text-caption font-medium text-ink-2 md:grid', GRID)}>
                <span>{u.colLine}</span>
                <span>{u.username}</span>
                <span>{u.fullName}</span>
                <span>{u.email}</span>
                <span>{u.roleLabel}</span>
                <span>{u.groupLabel}</span>
                <span>{u.colResult}</span>
            </li>
            {rows.map((row) => {
                const message = rowMessage(row);
                const error = row.status === 'ERROR';
                const warn = row.status === 'WARNING';
                return (
                    <li
                        key={row.line}
                        className={cx(
                            'grid grid-cols-1 gap-1 border-t border-line-subtle px-6 py-3 text-body max-sm:px-4 md:items-center md:gap-3',
                            GRID,
                            error && 'bg-danger-soft/60',
                            warn && 'bg-warn-soft/60',
                        )}
                    >
                        <span className="text-ink-2 tabular-nums">
                            <span className="md:sr-only">{u.colLine} </span>
                            {row.line}
                        </span>
                        <span className="min-w-0 break-all font-code text-body-sm text-ink">{row.username}</span>
                        <span className="min-w-0 break-words text-ink">{row.fullName}</span>
                        <span className="min-w-0 text-ink-2 [overflow-wrap:anywhere]">{row.email}</span>
                        <span className="text-ink-2">{row.role}</span>
                        <span className="min-w-0 break-words text-ink-2">{row.group}</span>
                        <span className="min-w-0">
                            {error ? (
                                <span className="inline-flex items-start gap-1.5 text-body-sm font-medium text-danger-ink">
                                    <CircleAlert aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-danger" />
                                    <span className="min-w-0 break-words">{message}</span>
                                </span>
                            ) : warn ? (
                                <span className="inline-flex items-start gap-1.5 text-body-sm font-medium text-warn-ink">
                                    <TriangleAlert aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-warn-icon" />
                                    <span className="min-w-0 break-words">{message}</span>
                                </span>
                            ) : (
                                <Count tone="success" icon={CircleCheck}>
                                    {u.ready}
                                </Count>
                            )}
                        </span>
                    </li>
                );
            })}
        </ul>
    );
}

/**
 * U4a–U4d CSV import (Figma 304:15014 / 15381 / 15846 / 16062):
 * choose a file → the server checks every row → confirm (with or without
 * invitation e-mails) → summary. The server keeps the checked rows; confirm
 * sends only the import id, never the rows.
 */
export default function ImportView({ user }) {
    const toast = useToast();
    const session = useSessionGuard();
    const [step, setStep] = useState('upload'); // upload | review | done
    const [file, setFile] = useState(null);
    const [checking, setChecking] = useState(false);
    const [fileError, setFileError] = useState('');
    const [preview, setPreview] = useState(null);
    const [tab, setTab] = useState('all');
    const [page, setPage] = useState(1);
    const [confirming, setConfirming] = useState(false);
    const [invite, setInvite] = useState(true);
    const [summary, setSummary] = useState(null);
    const lock = useRef(false);

    const totals = useMemo(() => previewTotals(preview), [preview]);
    const shown = useMemo(() => filterPreview(preview?.rows, tab), [preview, tab]);
    const pageCount = Math.max(1, Math.ceil(shown.length / ROWS_PER_PAGE));
    const currentPage = Math.min(page, pageCount);
    const pageRows = shown.slice((currentPage - 1) * ROWS_PER_PAGE, currentPage * ROWS_PER_PAGE);
    const errorRows = useMemo(() => filterPreview(preview?.rows, 'errors'), [preview]);

    const check = async (next) => {
        setFile(next);
        setFileError('');
        if (!next || lock.current) return;
        lock.current = true;
        setChecking(true);
        try {
            const result = await previewImport(next);
            if (session.check(result)) return;
            if (!result.ok) {
                setFileError(result.error?.message || u.saveFailed);
                return;
            }
            setPreview(result.data);
            setTab('all');
            setPage(1);
            setStep('review');
        } finally {
            lock.current = false;
            setChecking(false);
        }
    };

    const restart = () => {
        setStep('upload');
        setFile(null);
        setPreview(null);
        setSummary(null);
        setFileError('');
        setInvite(true);
    };

    const runImport = async () => {
        const result = await confirmImport(preview.importId, invite);
        if (session.check(result)) {
            setConfirming(false);
            return;
        }
        if (!result.ok) {
            const code = result.error?.code;
            if (code === 'ALREADY_IMPORTED' && result.data?.summary) {
                toast.error(u.alreadyImported);
                setSummary(result.data.summary);
                setStep('done');
            } else if (code === 'IMPORT_NOT_FOUND') {
                toast.error(u.expired);
                restart();
            } else toast.error(result.error?.message || u.saveFailed);
            setConfirming(false);
            return;
        }
        setSummary(result.data);
        setConfirming(false);
        setStep('done');
        toast.success(u.importedToast(Number(result.data?.imported) || 0));
    };

    const skippedRows = useMemo(() => {
        const fromPreview = errorRows.map((row) => ({ line: row.line, username: row.username, reason: rowMessage(row) }));
        const fromConfirm = Array.isArray(summary?.skipped) ? summary.skipped : [];
        return [...fromPreview, ...fromConfirm].sort((a, b) => Number(a.line) - Number(b.line));
    }, [errorRows, summary]);

    const stepperStep = step === 'review' && confirming ? 'confirm' : step;

    return (
        <AdminShell
            user={user}
            activeHref={ROUTES.list}
            breadcrumb={<Breadcrumb items={[{ label: u.back, href: ROUTES.list }]} />}
            title={u.importTitle}
            actions={
                <a href={ROUTES.template} download className={buttonClasses({ variant: 'secondary' })}>
                    <Download aria-hidden="true" size={18} />
                    {u.downloadTemplate}
                </a>
            }
        >
            <Stepper steps={stepsFor(stepperStep)} label={u.stepsLabel} />

            {step === 'upload' ? (
                <>
                    <Card title={u.fileCard}>
                        <div className="p-6 max-sm:p-4">
                            <Dropzone
                                label={u.fileLabel}
                                labelHidden
                                accept=".csv,text/csv"
                                acceptLabel="CSV"
                                maxSize={MAX_BYTES}
                                limitText={u.fileLimit}
                                prompt={u.filePrompt}
                                tooLargeLabel={u.fileTooLarge}
                                wrongTypeLabel={u.fileWrongType}
                                file={file}
                                onFileChange={check}
                                error={fileError || undefined}
                                disabled={checking}
                            />
                            {checking ? (
                                <p role="status" className="m-0 mt-3 text-body-sm text-ink-2">
                                    {u.checking}
                                </p>
                            ) : null}
                        </div>
                    </Card>
                    <Card title={u.columnsCard}>
                        <ul className="m-0 list-none p-0">
                            <li aria-hidden="true" className="hidden grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,2.4fr)_minmax(0,1.4fr)] gap-4 bg-subtle px-6 py-2.5 text-caption font-medium text-ink-2 md:grid">
                                <span>{u.colColumn}</span>
                                <span>{u.colRequired}</span>
                                <span>{u.colAccepts}</span>
                                <span>{u.colExample}</span>
                            </li>
                            {u.columns.map((column) => (
                                <li
                                    key={column.name}
                                    className="grid grid-cols-1 gap-1 border-t border-line-subtle px-6 py-3.5 text-body max-sm:px-4 md:grid-cols-[minmax(0,1fr)_minmax(0,0.8fr)_minmax(0,2.4fr)_minmax(0,1.4fr)] md:gap-4"
                                >
                                    <span className="font-code text-ink">{column.name}</span>
                                    <span className="text-ink-2">{column.required ? u.required : u.optional}</span>
                                    <span className="min-w-0 text-ink">{column.accepts}</span>
                                    <span className="min-w-0 break-all font-code text-body-sm text-ink-2">{column.example}</span>
                                </li>
                            ))}
                        </ul>
                    </Card>
                </>
            ) : null}

            {step === 'review' && preview ? (
                <>
                    <Card>
                        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 px-6 py-4 max-sm:px-4">
                            <span className="inline-flex min-w-0 items-center gap-2">
                                <FileText aria-hidden="true" size={18} className="shrink-0 text-ink-3" />
                                <span className="min-w-0 break-all text-body font-semibold text-ink">{preview.fileName}</span>
                                <span className="shrink-0 text-body-sm text-ink-2 tabular-nums">{u.rows(totals.rows)}</span>
                            </span>
                            <span className="flex flex-wrap items-center gap-2 sm:ml-auto">
                                <Count tone="success" icon={CircleCheck}>
                                    {u.readyCount(totals.valid)}
                                </Count>
                                {totals.warnings ? (
                                    <Count tone="warning" icon={TriangleAlert}>
                                        {u.warnCount(totals.warnings)}
                                    </Count>
                                ) : null}
                                {totals.errors ? (
                                    <Count tone="danger" icon={CircleAlert}>
                                        {u.errorCount(totals.errors)}
                                    </Count>
                                ) : null}
                                <Button variant="ghost" size="sm" leadingIcon={Upload} onClick={restart}>
                                    {u.changeFile}
                                </Button>
                            </span>
                        </div>
                        {Array.isArray(preview.warnings) && preview.warnings.length ? (
                            <ul className="m-0 flex list-none flex-col gap-2 border-t border-line-subtle px-6 py-3 max-sm:px-4">
                                {preview.warnings.map((warning, index) => (
                                    <li key={`${warning.code}-${index}`} className="flex items-start gap-2 text-body-sm text-warn-ink">
                                        <TriangleAlert aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-warn-icon" />
                                        <span className="min-w-0 break-words">{warning.message}</span>
                                    </li>
                                ))}
                            </ul>
                        ) : null}
                    </Card>

                    <Tabs value={tab} onValueChange={(next) => { setTab(next); setPage(1); }} variant="segment" label={u.previewLabel} className="flex flex-col gap-4">
                        <TabList className="w-fit max-w-full">
                            <Tab value="all">{`${u.tabAll} ${totals.rows.toLocaleString('th-TH')}`}</Tab>
                            <Tab value="errors">{`${u.tabErrors} ${totals.errors.toLocaleString('th-TH')}`}</Tab>
                            {totals.warnings ? <Tab value="warnings">{`${u.tabWarnings} ${totals.warnings.toLocaleString('th-TH')}`}</Tab> : null}
                        </TabList>
                        <Card>
                            {pageRows.length ? (
                                <PreviewList rows={pageRows} />
                            ) : (
                                <p className="m-0 px-6 py-10 text-center text-body text-ink-2">{totals.rows ? u.previewFiltered : u.previewEmpty}</p>
                            )}
                            {shown.length > ROWS_PER_PAGE ? (
                                <div className="border-t border-line-subtle px-4 py-3">
                                    <Pagination page={currentPage} pageSize={ROWS_PER_PAGE} total={shown.length} unit={u.colLine} onPageChange={setPage} />
                                </div>
                            ) : null}
                        </Card>
                    </Tabs>

                    <div className="flex flex-wrap items-center justify-end gap-2 max-sm:[&>*]:flex-1">
                        {totals.errors ? (
                            <a href={ROUTES.errorsCsv(preview.importId)} download className={buttonClasses({ variant: 'secondary' })}>
                                <Download aria-hidden="true" size={18} />
                                {u.downloadErrors}
                            </a>
                        ) : null}
                        <Button leadingIcon={Upload} disabled={totals.valid === 0} onClick={() => setConfirming(true)}>
                            {totals.valid === 0 ? u.nothingToImport : u.importButton(totals.valid, totals.errors)}
                        </Button>
                    </div>
                </>
            ) : null}

            {step === 'done' && summary ? (
                <>
                    <Card>
                        <div className="flex flex-col gap-5 p-6 max-sm:p-4">
                            <h2 className="m-0 inline-flex items-center gap-3 text-h4 text-ink">
                                <span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-pill bg-success-soft text-success">
                                    <CircleCheck size={22} />
                                </span>
                                {u.summaryTitle(Number(summary.imported) || 0)}
                            </h2>
                            <dl className="m-0 grid grid-cols-1 gap-3 sm:grid-cols-3">
                                <Stat label={u.summaryCreated} value={summary.imported} />
                                <Stat label={u.summarySkipped} value={skippedRows.length} tone={skippedRows.length ? 'danger' : undefined} />
                                <Stat label={u.summaryInvited} value={summary.invitationsSent} />
                                {Number(summary.invitationsFailed) > 0 ? <Stat label={u.summaryInviteFailed} value={summary.invitationsFailed} tone="danger" /> : null}
                            </dl>
                            <div className="flex flex-wrap gap-2">
                                <Link href={ROUTES.list} className={buttonClasses({ variant: 'primary' })}>
                                    <Users aria-hidden="true" size={18} />
                                    {u.goToUsers}
                                </Link>
                                {totals.errors && preview?.importId ? (
                                    <a href={ROUTES.errorsCsv(preview.importId)} download className={buttonClasses({ variant: 'secondary' })}>
                                        <Download aria-hidden="true" size={18} />
                                        {u.downloadSkipped}
                                    </a>
                                ) : null}
                                <Button variant="ghost" leadingIcon={Upload} onClick={restart}>
                                    {u.importAnother}
                                </Button>
                            </div>
                        </div>
                    </Card>
                    {skippedRows.length ? (
                        <Card title={u.skippedTitle(skippedRows.length)}>
                            <ul className="m-0 list-none p-0">
                                <li aria-hidden="true" className="hidden grid-cols-[3.5rem_minmax(0,1.2fr)_minmax(0,3fr)] gap-3 bg-subtle px-6 py-2.5 text-caption font-medium text-ink-2 md:grid">
                                    <span>{u.colLine}</span>
                                    <span>{u.username}</span>
                                    <span>{u.colReason}</span>
                                </li>
                                {skippedRows.map((row) => (
                                    <li key={`${row.line}-${row.username}`} className="grid grid-cols-1 gap-1 border-t border-line-subtle px-6 py-3 text-body max-sm:px-4 md:grid-cols-[3.5rem_minmax(0,1.2fr)_minmax(0,3fr)] md:gap-3">
                                        <span className="text-ink-2 tabular-nums">
                                            <span className="md:sr-only">{u.colLine} </span>
                                            {row.line}
                                        </span>
                                        <span className="min-w-0 break-all font-code text-body-sm text-ink">{row.username}</span>
                                        <span className="inline-flex min-w-0 items-start gap-1.5 text-body-sm font-medium text-danger-ink">
                                            <CircleAlert aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-danger" />
                                            <span className="min-w-0 break-words">{row.reason}</span>
                                        </span>
                                    </li>
                                ))}
                            </ul>
                        </Card>
                    ) : null}
                </>
            ) : null}

            {confirming && preview ? (
                <ConfirmDialog
                    open
                    size="md"
                    icon={Upload}
                    title={u.confirmTitle(totals.valid)}
                    details={[
                        { label: u.confirmFile, value: preview.fileName },
                        { label: u.confirmImport, value: u.count(totals.valid) },
                        ...(totals.errors ? [{ label: u.confirmSkip, value: u.confirmSkipValue(totals.errors) }] : []),
                        { label: u.confirmPasswordRow, value: invite ? u.confirmInvite : u.confirmNoInvite },
                    ]}
                    warning={invite ? u.confirmWarningInvite(totals.valid) : u.confirmWarning}
                    confirmLabel={u.confirmButton(totals.valid)}
                    onCancel={() => setConfirming(false)}
                    onConfirm={runImport}
                >
                    <Switch label={u.inviteToggle} checked={invite} onCheckedChange={setInvite} />
                </ConfirmDialog>
            ) : null}

            {session.dialog}
        </AdminShell>
    );
}

function Stat({ label, value, tone }) {
    return (
        <div className="flex flex-col gap-1 rounded-panel border border-line-subtle bg-subtle px-4 py-3">
            <dt className="text-body-sm text-ink-2">{label}</dt>
            <dd className={cx('m-0 text-h3 tabular-nums', tone === 'danger' ? 'text-danger-ink' : 'text-ink')}>{(Number(value) || 0).toLocaleString('th-TH')}</dd>
        </div>
    );
}
