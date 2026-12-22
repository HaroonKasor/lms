'use client';

import { useEffect, useRef, useState } from 'react';
import {
    Avatar,
    Breadcrumb,
    Button,
    DateRangePicker,
    Dropzone,
    Field,
    Markdown,
    ProgressBar,
    ProgressRing,
    QRCode,
    RichTextEditor,
    Stars,
    StarsInput,
    Stepper,
    formatRange,
    useToast,
} from '@/components/ui';
import { Cell, Grid, Group, Section } from './parts';
import { copy0c as c, sampleEditor, sampleMarkdown, steps, stepsError } from './demo0c';

const MB = 1024 * 1024;

function useFakeUpload() {
    const [progress, setProgress] = useState(null);
    const timer = useRef(null);
    useEffect(() => () => clearInterval(timer.current), []);
    const start = () => {
        clearInterval(timer.current);
        setProgress(0);
        timer.current = setInterval(() => {
            setProgress((p) => {
                if (p >= 100) {
                    clearInterval(timer.current);
                    return 100;
                }
                return Math.min(100, p + 8);
            });
        }, 250);
    };
    const cancel = () => {
        clearInterval(timer.current);
        setProgress(null);
    };
    return { progress, start, cancel };
}

export default function WidgetsPreview() {
    const toast = useToast();
    const [rating, setRating] = useState(0);
    const [range, setRange] = useState({ from: '2026-11-01', to: '2026-11-13' });
    const [description, setDescription] = useState(sampleEditor);
    const [zipFile, setZipFile] = useState(null);
    const upload = useFakeUpload();

    return (
        <Section id="sec-widgets" title={c.widgets}>
            <Group title={c.stars}>
                <Grid min={220}>
                    <Cell label="4.5">
                        <Stars value={4.5} showValue />
                    </Cell>
                    <Cell label="3">
                        <Stars value={3} size="sm" showValue />
                    </Cell>
                    <Cell label={c.starsInput} wide>
                        <Field label={c.starsInput} required error={rating ? undefined : c.starsInputError}>
                            <StarsInput label={c.starsInput} value={rating} onChange={setRating} invalid={!rating} />
                        </Field>
                    </Cell>
                </Grid>
            </Group>

            <Group title={c.progress}>
                <Grid min={220}>
                    <Cell label="ProgressBar 42%" wide>
                        <ProgressBar value={42} label={c.progressLabel} />
                    </Cell>
                    <Cell label="ProgressBar 100% (success)" wide>
                        <ProgressBar value={100} tone="success" label={c.progressLabel} />
                    </Cell>
                    <Cell label="ProgressRing">
                        <ProgressRing value={42} label={c.progressLabel} />
                        <ProgressRing value={100} tone="success" size={72} stroke={7} label={c.progressLabel} />
                        <span data-preview="ring-inverse" className="inline-flex rounded-control bg-ink p-3">
                            <ProgressRing value={60} tone="inverse" size={56} label={c.progressLabel} />
                        </span>
                    </Cell>
                </Grid>
            </Group>

            <Group title={c.stepper}>
                <div className="flex flex-col gap-5">
                    <Stepper steps={steps} onStepClick={(id) => toast.info(c.stepperClicked(steps.find((s) => s.id === id)?.label))} />
                    <Stepper steps={stepsError} />
                </div>
            </Group>

            <Group title={c.dropzone}>
                <div className="grid gap-5 lg:grid-cols-2">
                    <div className="flex flex-col gap-3">
                        <Dropzone
                            label={c.dropLabel}
                            required
                            accept=".zip"
                            acceptLabel="ZIP"
                            maxSize={200 * MB}
                            limitText={c.dropLimit}
                            file={zipFile}
                            onFileChange={(f) => {
                                setZipFile(f);
                                upload.cancel();
                            }}
                            progress={upload.progress ?? undefined}
                            onCancel={upload.cancel}
                        />
                        <Button variant="secondary" size="sm" disabled={!zipFile} onClick={upload.start} className="w-fit">
                            {c.simulate}
                        </Button>
                    </div>
                    <Dropzone label={c.dropCover} accept="image/png,image/jpeg,image/webp" acceptLabel="PNG, JPG, WEBP" maxSize={4 * MB} limitText={c.dropCoverLimit} />
                    <Dropzone
                        label={`${c.dropLabel} · ตรวจไม่ผ่าน`}
                        accept=".zip"
                        file={{ name: 'customer-service-tincan.zip', size: 131.5 * MB, type: 'application/zip' }}
                        error={c.dropServerError}
                    />
                    <Dropzone
                        label={`${c.dropLabel} · กำลังอัปโหลด`}
                        accept=".zip"
                        file={{ name: 'customer-service-tincan.zip', size: 131.5 * MB, type: 'application/zip' }}
                        progress={64}
                        onCancel={() => {}}
                    />
                </div>
            </Group>

            <Group title={c.qr}>
                <QRCode value={c.qrValue} label={c.qrLabel} downloadName="GSU-69-04821.png" />
            </Group>

            <Group title={c.richText}>
                <div className="grid gap-5 lg:grid-cols-2">
                    <div className="flex flex-col gap-2">
                        <span className="text-caption text-ink-3">{c.renderer}</span>
                        <div className="rounded-panel border border-line p-4">
                            <Markdown source={sampleMarkdown} />
                        </div>
                    </div>
                    <Field label={c.editor}>
                        <RichTextEditor value={description} onChange={setDescription} maxLength={5000} />
                    </Field>
                </div>
            </Group>

            <Group title={c.dateRange}>
                <Grid min={280}>
                    <Field label={c.dateRange}>
                        <DateRangePicker value={range} onChange={setRange} name="report" />
                    </Field>
                    <Cell label="ISO">
                        <code className="font-code text-body-sm text-ink">{JSON.stringify(range)}</code>
                        <span className="text-body-sm text-ink-2">{formatRange(range)}</span>
                    </Cell>
                </Grid>
            </Group>

            <Group title={c.avatar}>
                <div className="flex flex-col gap-4">
                    <div className="flex flex-wrap items-center gap-3">
                        {c.names.map((name, i) => (
                            <span key={name} className="inline-flex items-center gap-2">
                                <Avatar name={name} size={['sm', 'md', 'lg'][i]} />
                                <span className="text-body text-ink">{name}</span>
                            </span>
                        ))}
                        <Avatar name="รูปเสีย" src="/missing-avatar.png" size="lg" labelled />
                    </div>
                    <Breadcrumb items={[{ label: 'Excel พื้นฐานสำหรับงานประจำวัน', href: '/dev/ui' }]} />
                    <Breadcrumb
                        includesCurrent
                        items={[
                            { label: 'คอร์ส', href: '/dev/ui' },
                            { label: 'Excel พื้นฐานสำหรับงานประจำวัน', href: '/dev/ui' },
                            { label: 'แก้ไขคอร์ส' },
                        ]}
                    />
                </div>
            </Group>
        </Section>
    );
}
