'use client';

import { useState } from 'react';
import { ArrowRightLeft, Download, FileSpreadsheet, FileText, RefreshCw, Trash2, UserRound } from 'lucide-react';
import {
    Button,
    ConfirmDialog,
    Drawer,
    EmptyState,
    ErrorState,
    Field,
    Menu,
    Modal,
    NoResultsState,
    Pagination,
    Select,
    Skeleton,
    SkeletonText,
    Tooltip,
    useToast,
} from '@/components/ui';
import { Cell, Grid, Group, Section } from './parts';
import { copy0b as c } from './demoData';

const CATEGORY_OPTIONS = [
    { value: 'safety', label: 'ความปลอดภัย' },
    { value: 'service', label: 'งานบริการ' },
    { value: 'office', label: 'งานสำนักงาน' },
];

const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export default function OverlaysPreview() {
    const toast = useToast();
    const [open, setOpen] = useState(null); // 'modal' | 'confirm' | 'danger' | 'typed' | 'drawer'
    const [category, setCategory] = useState('service');
    const [pageA, setPageA] = useState(1);
    const [pageB, setPageB] = useState(10);
    const close = () => setOpen(null);

    return (
        <>
            <Section id="sec-overlays" title={c.overlays}>
                <Group title="Modal · ConfirmDialog · Drawer">
                    <div className="flex flex-wrap gap-3">
                        <Button variant="secondary" onClick={() => setOpen('modal')}>{c.openModal}</Button>
                        <Button variant="secondary" leadingIcon={ArrowRightLeft} onClick={() => setOpen('confirm')}>{c.openConfirm}</Button>
                        <Button variant="danger" leadingIcon={Trash2} onClick={() => setOpen('danger')}>{c.openDanger}</Button>
                        <Button variant="danger" leadingIcon={Trash2} onClick={() => setOpen('typed')}>{c.openTyped}</Button>
                        <Button variant="secondary" leadingIcon={UserRound} onClick={() => setOpen('drawer')}>{c.openDrawer}</Button>
                    </div>
                </Group>
                <Group title="Toast">
                    <div className="flex flex-wrap gap-3">
                        <Button variant="secondary" onClick={() => toast.success(c.toastSuccessText)}>{c.toastSuccess}</Button>
                        <Button variant="secondary" onClick={() => toast.error(c.toastErrorText)}>{c.toastError}</Button>
                        <Button
                            variant="secondary"
                            onClick={() =>
                                toast.info(c.toastInfoText, { action: { label: c.toastUndo, onClick: () => toast.success(c.toastUndone) } })
                            }
                        >
                            {c.toastInfo}
                        </Button>
                    </div>
                </Group>
            </Section>

            <Section id="sec-menu" title={c.menuTooltip}>
                <Grid min={200}>
                    <Cell label="Menu · ปุ่มข้อความ">
                        <Menu
                            buttonLabel={c.exportMenu}
                            icon={Download}
                            align="start"
                            items={[
                                { label: c.exportCsv, icon: FileText, onSelect: () => toast.info(c.exportDone) },
                                { label: c.exportXlsx, icon: FileSpreadsheet, onSelect: () => toast.info(c.exportDone) },
                            ]}
                        />
                    </Cell>
                    <Cell label="Tooltip · โฟกัสหรือชี้">
                        <Tooltip content={c.tooltipDownload}>
                            <Button variant="secondary" icon={Download} aria-label={c.download} />
                        </Tooltip>
                        <Tooltip content={c.tooltipRefresh} placement="bottom">
                            <Button variant="ghost" icon={RefreshCw} aria-label={c.refresh} />
                        </Tooltip>
                    </Cell>
                </Grid>
            </Section>

            <Section id="sec-feedback" title={c.feedback}>
                <Grid min={300}>
                    <Cell label={c.skeleton} wide>
                        <div className="flex w-full flex-col gap-3" aria-hidden="true">
                            <Skeleton width="40%" height={20} />
                            <SkeletonText lines={3} />
                        </div>
                    </Cell>
                </Grid>
                <div className="grid gap-4 lg:grid-cols-3">
                    <div className="rounded-panel border border-line">
                        <EmptyState title={c.emptyTitle} action={<Button size="sm">{c.addCourse}</Button>} />
                    </div>
                    <div className="rounded-panel border border-line">
                        <NoResultsState title={c.noResults('ปฐมนิเทศ')} action={<Button size="sm" variant="secondary">{c.clearFilters}</Button>} />
                    </div>
                    <div className="rounded-panel border border-line">
                        <ErrorState message={c.errorMessage} onRetry={() => toast.info(c.refresh)} />
                    </div>
                </div>
                <Group title={c.pagination}>
                    <div className="flex flex-col gap-3">
                        <div className="rounded-panel border border-line">
                            <Pagination page={pageA} pageSize={8} total={24} unit={c.unit} onPageChange={setPageA} />
                        </div>
                        <div className="rounded-panel border border-line">
                            <Pagination
                                page={pageB}
                                pageSize={20}
                                total={400}
                                unit={c.unit}
                                onPageChange={setPageB}
                                pageSizeOptions={[20, 50, 100]}
                                onPageSizeChange={() => {}}
                            />
                        </div>
                    </div>
                </Group>
            </Section>

            <Modal
                open={open === 'modal'}
                onClose={close}
                title={c.modalTitle}
                footer={
                    <>
                        <Button variant="secondary" onClick={close}>{c.cancel}</Button>
                        <Button
                            onClick={() => {
                                close();
                                toast.success(c.modalDone);
                            }}
                        >
                            {c.modalSave}
                        </Button>
                    </>
                }
            >
                <Field label={c.modalField} required>
                    <Select options={CATEGORY_OPTIONS} value={category} onChange={setCategory} />
                </Field>
            </Modal>

            <ConfirmDialog
                open={open === 'confirm'}
                title={c.confirmTitle}
                icon={ArrowRightLeft}
                details={c.confirmDetails}
                confirmLabel={c.confirmLabel}
                onCancel={close}
                onConfirm={async () => {
                    await wait(600);
                    close();
                    toast.success(c.confirmDone);
                }}
            />

            <ConfirmDialog
                open={open === 'danger'}
                tone="danger"
                title={c.dangerTitle}
                details={c.dangerDetails}
                warning={c.dangerWarning}
                confirmLabel={c.dangerLabel}
                onCancel={close}
                onConfirm={() => {
                    close();
                    toast.success(c.dangerDone);
                }}
            />

            <ConfirmDialog
                open={open === 'typed'}
                tone="danger"
                title={c.typedTitle}
                details={c.typedDetails}
                warning={c.typedWarning}
                confirmText={c.typedWord}
                confirmLabel={c.typedLabel}
                onCancel={close}
                onConfirm={() => {
                    close();
                    toast.success(c.typedDone);
                }}
            />

            <Drawer
                open={open === 'drawer'}
                onClose={close}
                title={c.drawerTitle}
                footer={
                    <>
                        <Button variant="secondary" onClick={close}>{c.drawerClose}</Button>
                        <Button onClick={close}>{c.drawerSave}</Button>
                    </>
                }
            >
                <dl className="m-0 grid grid-cols-[minmax(0,auto)_minmax(0,1fr)] gap-x-6 gap-y-3 text-body">
                    {c.drawerRows.map(({ label, value }) => (
                        <div key={label} className="contents">
                            <dt className="text-ink-3">{label}</dt>
                            <dd className="m-0 min-w-0 break-words text-ink">{value}</dd>
                        </div>
                    ))}
                </dl>
            </Drawer>
        </>
    );
}
