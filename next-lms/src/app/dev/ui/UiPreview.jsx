'use client';

import { useState } from 'react';
import { Download, EllipsisVertical, FileText, Play, Plus, Search, Trash2, Video, X } from 'lucide-react';
import {
    Badge,
    Button,
    Checkbox,
    Field,
    Input,
    RadioGroup,
    Select,
    StatusPill,
    Switch,
    Tab,
    TabList,
    TabPanel,
    Tabs,
    Textarea,
} from '@/components/ui';
import { Cell, Grid, Group, Section } from './parts';
import OverlaysPreview from './OverlaysPreview';
import TablePreview from './TablePreview';
import CardsPreview from './CardsPreview';
import WidgetsPreview from './WidgetsPreview';

// Sample copy for the gallery only.
const copy = {
    pageTitle: 'ชุดคอมโพเนนต์ (0a)',
    tokens: 'โทเคน',
    colours: 'สี',
    radius: 'มุมโค้ง',
    shadows: 'เงา',
    type: 'ตัวอักษร',
    buttons: 'ปุ่ม',
    fields: 'ช่องกรอก',
    selection: 'ตัวเลือก',
    badges: 'ป้าย',
    tabs: 'แท็บ',
    states: {
        default: 'ปกติ',
        hover: 'ชี้',
        focus: 'โฟกัส',
        disabled: 'ปิดใช้',
        loading: 'กำลังทำ',
        filled: 'กรอกแล้ว',
        error: 'ผิดพลาด',
        checked: 'เลือก',
        mixed: 'บางส่วน',
        on: 'เปิด',
        off: 'ปิด',
    },
    sizes: { sm: 'SM 32', md: 'MD 40', lg: 'LG 44', pill: 'LG pill', icon: 'ไอคอน' },
    button: 'สร้างคอร์ส',
    learnerButton: 'เรียนต่อ',
    linkButton: 'ดูทั้งหมด',
    deleteButton: 'ลบคอร์ส',
    exportButton: 'ส่งออก',
    rowMenu: 'เมนูของแถว',
    close: 'ปิด',
    courseName: 'ชื่อคอร์ส',
    courseValue: 'ความปลอดภัยในคลังสินค้า',
    coursePlaceholder: 'เช่น ความปลอดภัยในคลังสินค้า',
    courseError: 'กรอกชื่อคอร์ส',
    search: 'ค้นหาคอร์ส',
    detail: 'รายละเอียด',
    detailValue: 'ข้อความหลายบรรทัด',
    detailError: 'รายละเอียดยาวเกิน 2,000 ตัวอักษร',
    category: 'หมวดหมู่',
    categoryError: 'เลือกหมวดหมู่',
    activity: 'กิจกรรม:',
    categories: [
        { value: 'safety', label: 'ความปลอดภัย' },
        { value: 'service', label: 'งานบริการ' },
        { value: 'office', label: 'งานสำนักงาน' },
        { value: 'law', label: 'กฎหมายและ PDPA' },
        { value: 'archived', label: 'หมวดที่เก็บถาวร', disabled: true },
    ],
    activities: [
        { value: 'all', label: 'ทั้งหมด' },
        { value: 'enrol', label: 'ลงทะเบียน' },
        { value: 'finish', label: 'เรียนจบ' },
    ],
    noTimeLimit: 'ไม่จำกัดเวลา',
    selectAll: 'เลือกทั้งหมด',
    acceptTerms: 'ยอมรับเงื่อนไขการใช้งาน',
    acceptError: 'ต้องยอมรับเงื่อนไขก่อนลงทะเบียน',
    visibility: 'การมองเห็น',
    visibilityError: 'เลือกการมองเห็น',
    visibilityOptions: [
        { value: 'public', label: 'สาธารณะ' },
        { value: 'org', label: 'เฉพาะองค์กร' },
        { value: 'hidden', label: 'ซ่อน', disabled: true },
    ],
    publish: 'เปิดสาธารณะ',
    statuses: [
        { tone: 'success', label: 'เผยแพร่แล้ว' },
        { tone: 'warning', label: 'รออนุมัติ' },
        { tone: 'danger', label: 'ไม่ผ่าน' },
        { tone: 'info', label: 'กำลังเรียน' },
        { tone: 'neutral', label: 'ฉบับร่าง' },
    ],
    tags: [
        { tone: 'info', label: 'สื่อ', icon: Video },
        { tone: 'warning', label: 'เอกสาร', icon: FileText },
        { tone: 'success', label: 'วิดีโอ', icon: Play },
        { tone: 'neutral', label: 'ทั่วไป' },
    ],
    tabLessons: 'บทเรียน',
    tabNotes: 'ข้อความ',
    tabFiles: 'ไฟล์',
    tabOff: 'ปิดอยู่',
    panelLessons: 'เนื้อหาแท็บบทเรียน',
    panelNotes: 'เนื้อหาแท็บข้อความ',
    panelFiles: 'เนื้อหาแท็บไฟล์',
    segAll: 'ทั้งหมด',
    segActive: 'กำลังเรียน',
    segDone: 'เรียนจบ',
};

const COLOR_GROUPS = [
    ['brand', ['brand', 'brand-strong', 'brand-soft', 'brand-tint', 'brand-line', 'focus']],
    ['ink', ['ink', 'ink-2', 'ink-3', 'ink-disabled', 'ink-icon']],
    ['surface', ['surface', 'canvas', 'subtle', 'muted', 'hover', 'inverse']],
    ['line', ['line', 'line-subtle', 'line-strong', 'line-input']],
    ['success', ['success', 'success-ink', 'success-soft']],
    ['warn', ['warn', 'warn-icon', 'warn-ink', 'warn-soft']],
    ['danger', ['danger', 'danger-line', 'danger-ink', 'danger-soft']],
    ['info', ['info', 'info-ink', 'info-soft']],
];

const RADII = [
    ['tag', 'rounded-tag', '6'],
    ['control-sm', 'rounded-control-sm', '8'],
    ['control', 'rounded-control', '12'],
    ['panel', 'rounded-panel', '16'],
    ['card', 'rounded-card', '20'],
    ['pill', 'rounded-pill', '999'],
];

const SHADOWS = [
    ['elev-xs', 'shadow-elev-xs'],
    ['elev-sm', 'shadow-elev-sm'],
    ['elev-md', 'shadow-elev-md'],
    ['elev-lg', 'shadow-elev-lg'],
    ['elev-xl', 'shadow-elev-xl'],
    ['focus', 'shadow-focus'],
];

const TYPE = [
    ['text-h1', 'H1 32/48 · หัวข้อหลักของหน้า'],
    ['text-h2', 'H2 24/36 · หัวข้อส่วน'],
    ['text-h3', 'H3 20/30 · หัวการ์ด'],
    ['text-h4', 'H4 18/28 · หัวข้อย่อย'],
    ['text-body-lg', 'Body L 16/26 · เนื้อหาผู้เรียน'],
    ['text-body', 'Body 14/22 · ข้อความทั่วไป'],
    ['text-body-sm', 'Body S 13/20 · ป้ายชื่อช่องกรอก'],
    ['text-caption', 'Caption 12/18 · ป้ายสถานะ'],
    ['text-stat', '1,240'],
];

const VARIANTS = ['primary', 'secondary', 'ghost', 'danger', 'link'];

function TokensSection() {
    return (
        <Section id="sec-tokens" title={copy.tokens}>
            <Group title={copy.colours}>
                <div className="flex flex-col gap-4">
                    {COLOR_GROUPS.map(([group, names]) => (
                        <div key={group} className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(min(120px, 100%), 1fr))' }}>
                            {names.map((name) => (
                                <div key={name} className="flex min-w-0 items-center gap-2">
                                    <span
                                        className="size-8 shrink-0 rounded-control-sm border border-line"
                                        style={{ background: `var(--color-${name})` }}
                                    />
                                    <span className="min-w-0 truncate font-code text-caption text-ink-2">{name}</span>
                                </div>
                            ))}
                        </div>
                    ))}
                </div>
            </Group>
            <Group title={copy.radius}>
                <Grid min={110}>
                    {RADII.map(([name, cls, px]) => (
                        <div key={name} className="flex flex-col items-start gap-2">
                            <span className={`h-12 w-20 border border-line-strong bg-subtle ${cls}`} />
                            <span className="font-code text-caption text-ink-2">
                                {name} · {px}
                            </span>
                        </div>
                    ))}
                </Grid>
            </Group>
            <Group title={copy.shadows}>
                <div className="rounded-panel bg-canvas p-5">
                    <Grid min={110}>
                        {SHADOWS.map(([name, cls]) => (
                            <div key={name} className="flex flex-col items-start gap-2">
                                <span className={`h-12 w-20 rounded-control bg-surface ${cls}`} />
                                <span className="font-code text-caption text-ink-2">{name}</span>
                            </div>
                        ))}
                    </Grid>
                </div>
            </Group>
            <Group title={copy.type}>
                <div className="flex flex-col gap-2">
                    {TYPE.map(([cls, sample]) => (
                        <div key={cls} className="flex min-w-0 flex-wrap items-baseline gap-x-4 gap-y-1">
                            <span className="w-28 shrink-0 font-code text-caption text-ink-3">{cls}</span>
                            <span className={`min-w-0 text-ink ${cls}`}>{sample}</span>
                        </div>
                    ))}
                </div>
            </Group>
        </Section>
    );
}

function ButtonsSection() {
    const s = copy.states;
    return (
        <Section id="sec-buttons" title={copy.buttons}>
            {VARIANTS.map((variant) => {
                const label = variant === 'danger' ? copy.deleteButton : variant === 'link' ? copy.linkButton : copy.button;
                const icon = variant === 'danger' ? Trash2 : variant === 'link' ? undefined : Plus;
                return (
                    <Group key={variant} title={variant}>
                        <Grid>
                            <Cell label={s.default}>
                                <Button variant={variant} leadingIcon={icon}>{label}</Button>
                            </Cell>
                            <Cell label={s.hover}>
                                <Button variant={variant} leadingIcon={icon} data-preview="hover">{label}</Button>
                            </Cell>
                            <Cell label={s.focus}>
                                <Button variant={variant} leadingIcon={icon} data-preview="focus">{label}</Button>
                            </Cell>
                            <Cell label={s.disabled}>
                                <Button variant={variant} leadingIcon={icon} disabled>{label}</Button>
                            </Cell>
                            <Cell label={s.loading}>
                                <Button variant={variant} leadingIcon={icon} loading>{label}</Button>
                            </Cell>
                        </Grid>
                    </Group>
                );
            })}
            <Group title="sizes">
                <Grid>
                    <Cell label={copy.sizes.sm}>
                        <Button size="sm" variant="secondary" leadingIcon={Download}>{copy.exportButton}</Button>
                    </Cell>
                    <Cell label={copy.sizes.md}>
                        <Button size="md" leadingIcon={Plus}>{copy.button}</Button>
                    </Cell>
                    <Cell label={copy.sizes.lg}>
                        <Button size="lg">{copy.learnerButton}</Button>
                    </Cell>
                    <Cell label={copy.sizes.pill}>
                        <Button size="lg" pill leadingIcon={Play}>{copy.learnerButton}</Button>
                    </Cell>
                </Grid>
            </Group>
            <Group title={copy.sizes.icon}>
                <Grid min={120}>
                    <Cell label="ghost md">
                        <Button variant="ghost" icon={EllipsisVertical} aria-label={copy.rowMenu} />
                    </Cell>
                    <Cell label="ghost sm">
                        <Button variant="ghost" size="sm" icon={X} aria-label={copy.close} />
                    </Cell>
                    <Cell label="outline md">
                        <Button variant="secondary" icon={EllipsisVertical} aria-label={copy.rowMenu} />
                    </Cell>
                    <Cell label={`outline ${s.hover}`}>
                        <Button variant="secondary" icon={EllipsisVertical} aria-label={copy.rowMenu} data-preview="hover" />
                    </Cell>
                    <Cell label={`outline ${s.focus}`}>
                        <Button variant="secondary" icon={EllipsisVertical} aria-label={copy.rowMenu} data-preview="focus" />
                    </Cell>
                    <Cell label={`outline ${s.disabled}`}>
                        <Button variant="secondary" icon={EllipsisVertical} aria-label={copy.rowMenu} disabled />
                    </Cell>
                </Grid>
            </Group>
        </Section>
    );
}

function FieldsSection() {
    const s = copy.states;
    const [category, setCategory] = useState('safety');
    const [activity, setActivity] = useState('all');
    return (
        <Section id="sec-fields" title={copy.fields}>
            <Group title="Input">
                <Grid min={260}>
                    <Field label={`${copy.courseName} · ${s.default}`} required>
                        <Input placeholder={copy.coursePlaceholder} />
                    </Field>
                    <Field label={`${copy.courseName} · ${s.filled}`} required>
                        <Input defaultValue={copy.courseValue} />
                    </Field>
                    <Field label={`${copy.courseName} · ${s.hover}`} required>
                        <Input placeholder={copy.coursePlaceholder} data-preview="hover" />
                    </Field>
                    <Field label={`${copy.courseName} · ${s.focus}`} required>
                        <Input defaultValue={copy.courseValue} data-preview="focus" />
                    </Field>
                    <Field label={`${copy.courseName} · ${s.error}`} required error={copy.courseError}>
                        <Input placeholder={copy.coursePlaceholder} />
                    </Field>
                    <Field label={`${copy.courseName} · ${s.disabled}`} disabled>
                        <Input defaultValue={copy.courseValue} />
                    </Field>
                    <Field label={copy.search}>
                        <Input type="search" leadingIcon={Search} placeholder={copy.search} />
                    </Field>
                </Grid>
            </Group>
            <Group title="Textarea">
                <Grid min={260}>
                    <Field label={`${copy.detail} · ${s.default}`}>
                        <Textarea defaultValue={copy.detailValue} />
                    </Field>
                    <Field label={`${copy.detail} · ${s.focus}`}>
                        <Textarea defaultValue={copy.detailValue} data-preview="focus" />
                    </Field>
                    <Field label={`${copy.detail} · ${s.error}`} error={copy.detailError}>
                        <Textarea defaultValue={copy.detailValue} />
                    </Field>
                    <Field label={`${copy.detail} · ${s.disabled}`} disabled>
                        <Textarea defaultValue={copy.detailValue} />
                    </Field>
                </Grid>
            </Group>
            <Group title="Select">
                <Grid min={260}>
                    <Field label={`${copy.category} · ${s.filled}`} required>
                        <Select options={copy.categories} value={category} onChange={setCategory} />
                    </Field>
                    <Field label={`${copy.category} · ${s.default}`}>
                        <Select options={copy.categories} />
                    </Field>
                    <Field label={`${copy.category} · ${s.focus}`}>
                        <Select options={copy.categories} defaultValue="service" data-preview="focus" />
                    </Field>
                    <Field label={`${copy.category} · ${s.error}`} required error={copy.categoryError}>
                        <Select options={copy.categories} />
                    </Field>
                    <Field label={`${copy.category} · ${s.disabled}`} disabled>
                        <Select options={copy.categories} defaultValue="office" />
                    </Field>
                    <div className="flex flex-col gap-1.5">
                        <span className="text-body-sm font-medium text-ink">FilterSelect</span>
                        <div className="w-fit max-w-full">
                            <Select
                                aria-label={copy.activity}
                                prefix={copy.activity}
                                options={copy.activities}
                                value={activity}
                                onChange={setActivity}
                            />
                        </div>
                    </div>
                </Grid>
            </Group>
        </Section>
    );
}

function SelectionSection() {
    const s = copy.states;
    return (
        <Section id="sec-selection" title={copy.selection}>
            <Group title="Checkbox">
                <Grid min={170}>
                    <Cell label={s.default}><Checkbox label={copy.noTimeLimit} /></Cell>
                    <Cell label={s.checked}><Checkbox label={copy.noTimeLimit} defaultChecked /></Cell>
                    <Cell label={s.mixed}><Checkbox label={copy.selectAll} indeterminate /></Cell>
                    <Cell label={s.hover}><Checkbox label={copy.noTimeLimit} data-preview="hover" /></Cell>
                    <Cell label={s.focus}><Checkbox label={copy.noTimeLimit} defaultChecked data-preview="focus" /></Cell>
                    <Cell label={s.disabled}><Checkbox label={copy.noTimeLimit} disabled /></Cell>
                    <Cell label={`${s.disabled} · ${s.checked}`}><Checkbox label={copy.noTimeLimit} disabled defaultChecked /></Cell>
                    <Cell label={s.error} wide>
                        <Field error={copy.acceptError}>
                            <Checkbox label={copy.acceptTerms} />
                        </Field>
                    </Cell>
                </Grid>
            </Group>
            <Group title="RadioGroup">
                <Grid min={220}>
                    <RadioGroup
                        label={`${copy.visibility} · ${s.default}`}
                        options={copy.visibilityOptions}
                        defaultValue="public"
                    />
                    <RadioGroup
                        label={`${copy.visibility} · ${s.hover} / ${s.focus}`}
                        options={[
                            { ...copy.visibilityOptions[0], preview: 'focus' },
                            { ...copy.visibilityOptions[1], preview: 'hover' },
                        ]}
                        defaultValue="public"
                    />
                    <RadioGroup
                        label={`${copy.visibility} · ${s.error}`}
                        options={copy.visibilityOptions.slice(0, 2)}
                        required
                        error={copy.visibilityError}
                    />
                    <RadioGroup
                        label={`${copy.visibility} · ${s.disabled}`}
                        options={copy.visibilityOptions.slice(0, 2)}
                        defaultValue="org"
                        disabled
                    />
                </Grid>
            </Group>
            <Group title="Switch">
                <Grid min={170}>
                    <Cell label={s.on}><Switch label={copy.publish} defaultChecked /></Cell>
                    <Cell label={s.off}><Switch label={copy.publish} /></Cell>
                    <Cell label={s.hover}><Switch label={copy.publish} data-preview="hover" /></Cell>
                    <Cell label={s.focus}><Switch label={copy.publish} defaultChecked data-preview="focus" /></Cell>
                    <Cell label={s.disabled}><Switch label={copy.publish} disabled defaultChecked /></Cell>
                </Grid>
            </Group>
        </Section>
    );
}

function BadgesSection() {
    return (
        <Section id="sec-badges" title={copy.badges}>
            <Group title="StatusPill">
                <div className="flex flex-wrap gap-3">
                    {copy.statuses.map(({ tone, label }) => (
                        <StatusPill key={tone} tone={tone}>{label}</StatusPill>
                    ))}
                </div>
            </Group>
            <Group title="Badge">
                <div className="flex flex-wrap gap-3">
                    {copy.tags.map(({ tone, label, icon }) => (
                        <Badge key={tone} tone={tone} icon={icon}>{label}</Badge>
                    ))}
                </div>
            </Group>
        </Section>
    );
}

function TabsSection() {
    return (
        <Section id="sec-tabs" title={copy.tabs}>
            <Group title="underline">
                <Tabs defaultValue="lessons" label={copy.tabs}>
                    <TabList>
                        <Tab value="lessons">{copy.tabLessons}</Tab>
                        <Tab value="notes" data-preview="hover">{copy.tabNotes}</Tab>
                        <Tab value="files" data-preview="focus">{copy.tabFiles}</Tab>
                        <Tab value="off" disabled>{copy.tabOff}</Tab>
                    </TabList>
                    <TabPanel value="lessons" className="pt-4 text-body text-ink-2">{copy.panelLessons}</TabPanel>
                    <TabPanel value="notes" className="pt-4 text-body text-ink-2">{copy.panelNotes}</TabPanel>
                    <TabPanel value="files" className="pt-4 text-body text-ink-2">{copy.panelFiles}</TabPanel>
                </Tabs>
            </Group>
            <Group title="segment">
                <Tabs defaultValue="all" variant="segment" label={copy.tabs}>
                    <TabList>
                        <Tab value="all">{copy.segAll}</Tab>
                        <Tab value="active" data-preview="hover">{copy.segActive}</Tab>
                        <Tab value="done" data-preview="focus">{copy.segDone}</Tab>
                    </TabList>
                </Tabs>
            </Group>
        </Section>
    );
}

export default function UiPreview() {
    return (
        <main className="min-h-screen bg-canvas font-brand text-ink">
            <div className="mx-auto flex w-full max-w-[1200px] flex-col gap-6 px-4 py-8 sm:px-8">
                <h1 className="text-h2 text-ink">{copy.pageTitle}</h1>
                <TokensSection />
                <ButtonsSection />
                <FieldsSection />
                <SelectionSection />
                <BadgesSection />
                <TabsSection />
                <OverlaysPreview />
                <TablePreview />
                <CardsPreview />
                <WidgetsPreview />
            </div>
        </main>
    );
}
