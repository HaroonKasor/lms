'use client';

import { useCallback, useRef } from 'react';
import { ImageOff } from 'lucide-react';
import { Field, Input, Tab, TabList, Tabs, cx } from '@/components/ui';
import { FIELD_NAMES, WIDTH_FIELDS, clampPercent } from './model';
import { c } from './strings';

/**
 * Text style of each field on the certificate, from Figma Learner/Certificate
 * in L-D2 (267:11810, 483 px tall): sizes are % of the sheet height, so a
 * stored `size` (0–1 of the height, as the PDF renderer reads it) overrides them.
 */
const STYLE = {
    recipient: { size: 6, className: 'font-semibold text-brand-strong' },
    course: { size: 4.1, className: 'font-semibold text-ink' },
    date: { size: 3, className: 'text-ink-2' },
    hours: { size: 3, className: 'text-ink-2' },
    certificateNumber: { size: 2.2, className: 'font-code text-ink-2' },
    signerName: { size: 3, className: 'font-semibold text-ink border-b border-line-strong pb-[0.6cqh] px-[2cqh]' },
    signerTitle: { size: 2.2, className: 'text-ink-2' },
};

/** What a field shows: the variable token, or sample / real values in "ข้อมูลตัวอย่าง". */
export function fieldText(name, { sample, values }) {
    const meta = c.fields[name];
    if (name === 'signerName' && sample && values.signerName.trim()) return values.signerName.trim();
    if (name === 'signerTitle' && sample && values.signerTitle.trim()) return values.signerTitle.trim();
    return sample ? meta.sample : meta.variable;
}

/** Signature image: the picked file (object URL, revoked on change), else a token box. */
function SignatureImage({ file }) {
    const ref = useCallback(
        (img) => {
            if (!img || !file || typeof URL.createObjectURL !== 'function') return undefined;
            const url = URL.createObjectURL(file);
            img.src = url;
            return () => URL.revokeObjectURL(url);
        },
        [file],
    );
    if (file) return <img ref={ref} alt="" className="pointer-events-none size-full object-contain" />;
    return <span className="pointer-events-none flex size-full items-center justify-center rounded-[0.6cqh] border border-dashed border-line-strong text-[2.4cqh] text-ink-3">{c.fields.signature.variable}</span>;
}

function Background({ file, url }) {
    const ref = useCallback(
        (img) => {
            if (!img || !file || typeof URL.createObjectURL !== 'function') return undefined;
            const objectUrl = URL.createObjectURL(file);
            img.src = objectUrl;
            return () => URL.revokeObjectURL(objectUrl);
        },
        [file],
    );
    const className = 'pointer-events-none absolute inset-0 size-full object-cover';
    if (file) return <img ref={ref} alt="" className={className} />;
    if (url) return <img src={url} alt="" className={className} />;
    return null;
}

/**
 * The default look of Figma Learner/Certificate (frame, mark + GoSkillUp,
 * "ใบประกาศนียบัตร", the two lead-in lines, the seal), drawn when the template
 * has no background picture. Only Figma assets: /brand/gsu-mark.svg and
 * /brand/certificate/*. The lead-in lines follow the recipient / course fields.
 */
function DefaultLook({ positions }) {
    const ry = Number(positions.recipient.y) || 50;
    const cy = Number(positions.course.y) || 65;
    const rx = Number(positions.recipient.x) || 50;
    const cx2 = Number(positions.course.x) || 50;
    return (
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <div className="absolute inset-[2.8cqh] rounded-[0.75cqh] border border-[#84caff]" />
            <div className="absolute left-1/2 top-[9cqh] flex -translate-x-1/2 items-center gap-[1.7cqh]">
                <img src="/brand/gsu-mark.svg" alt="" className="size-[6cqh]" />
                <span className="flex flex-col items-start">
                    <span className="text-[3.7cqh] font-bold leading-[4.3cqh] text-[#1b2027]" style={{ fontFamily: 'var(--font-outfit)' }}>
                        GoSkillUp
                    </span>
                    <span className="text-[1.5cqh] font-medium leading-[2.2cqh] text-[#1c78e2]">{c.tagline}</span>
                </span>
            </div>
            <p className="absolute left-1/2 top-[19cqh] m-0 -translate-x-1/2 whitespace-nowrap text-[7.4cqh] font-semibold leading-[11cqh] text-ink">{c.defaultHeading}</p>
            <p className="absolute m-0 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap text-[3cqh] text-ink-2" style={{ left: `${rx}%`, top: `${Math.max(ry - 7, 0)}%` }}>
                {c.givenTo}
            </p>
            <p className="absolute m-0 -translate-x-1/2 -translate-y-1/2 whitespace-nowrap text-[3cqh] text-ink-2" style={{ left: `${cx2}%`, top: `${Math.max(cy - 5, 0)}%` }}>
                {c.completedCourse}
            </p>
            <span className="absolute bottom-[4cqh] left-1/2 block size-[14cqh] -translate-x-1/2">
                <img src="/brand/certificate/seal-ring.svg" alt="" className="absolute inset-0 size-full" />
                <img src="/brand/certificate/seal-fill.png" alt="" className="absolute inset-[6.25%] size-[87.5%]" />
                <img src="/brand/certificate/seal-mark.svg" alt="" className="absolute left-[34.4%] top-[20.3%] size-[31.25%]" />
                <span className="absolute left-1/2 top-[57.8%] -translate-x-1/2 whitespace-nowrap text-[1.35cqh] font-medium leading-[1.8cqh] text-[#1466d2]">{c.sealVerified}</span>
            </span>
        </div>
    );
}

function FieldItem({ name, position, text, selected, onSelect, onMove, canvasRef, signatureFile }) {
    const drag = useRef(false);
    const x = Number(position.x) || 0;
    const y = Number(position.y) || 0;
    const size = Number(position.size) || 0;
    const isImage = WIDTH_FIELDS.has(name);
    const style = STYLE[name];

    const fromPointer = (event) => {
        const rect = canvasRef.current?.getBoundingClientRect();
        if (!rect || !rect.width || !rect.height) return;
        onMove(name, clampPercent(((event.clientX - rect.left) / rect.width) * 100), clampPercent(((event.clientY - rect.top) / rect.height) * 100));
    };

    return (
        <button
            type="button"
            data-field={name}
            aria-pressed={selected}
            aria-label={c.markerOf(c.fields[name].label, x, y)}
            onClick={() => onSelect(name)}
            onPointerDown={(event) => {
                onSelect(name);
                drag.current = true;
                event.currentTarget.setPointerCapture?.(event.pointerId);
            }}
            onPointerMove={(event) => {
                if (drag.current) fromPointer(event);
            }}
            onPointerUp={() => {
                drag.current = false;
            }}
            onKeyDown={(event) => {
                const step = event.shiftKey ? 5 : 0.5;
                const moves = { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] };
                const m = moves[event.key];
                if (!m) return;
                event.preventDefault();
                onMove(name, clampPercent(x + m[0]), clampPercent(y + m[1]));
            }}
            className={cx(
                'absolute -translate-x-1/2 -translate-y-1/2 cursor-move touch-none whitespace-nowrap rounded-[0.6cqh] leading-[1.45] outline-none',
                'ui-hover:outline-1 ui-hover:outline-dashed ui-hover:outline-brand ui-focus-visible:outline-2 ui-focus-visible:outline-focus',
                selected && 'outline-2 outline-dashed outline-brand',
                !isImage && style.className,
            )}
            style={{
                left: `${x}%`,
                top: `${y}%`,
                ...(isImage
                    ? { width: `${Math.max(size || (name === 'qr' ? 10 : 18), 3)}%`, aspectRatio: name === 'qr' ? '1 / 1' : '3 / 1' }
                    : { fontSize: `max(7px, ${size || style.size}cqh)` }),
            }}
        >
            {name === 'qr' ? <img src="/brand/certificate/qr-placeholder.svg" alt="" className="pointer-events-none size-full" /> : null}
            {name === 'signature' ? <SignatureImage file={signatureFile} /> : null}
            {!isImage ? <span className="pointer-events-none">{text}</span> : null}
        </button>
    );
}

/**
 * L-D2 canvas card (Figma 267:11801): "ตัวอย่างใบประกาศ" with the
 * ตัวแปร / ข้อมูลตัวอย่าง switch, the certificate with every field at its
 * stored position (drag, or arrow keys; Shift = 5 %), the numbers of the
 * selected field, and the "ตัวแปรที่แทรกได้" chips (each selects its field).
 */
export default function CanvasCard({ values, errors, sample, onSample, background, bundledBackground, privateBackground, signatureFile, selected, onSelect, onMove, onPosition }) {
    const canvasRef = useRef(null);
    const showDefault = !background && !bundledBackground;
    const sel = values.positions[selected];
    const selLabel = c.fields[selected].label;
    const sizeLabel = WIDTH_FIELDS.has(selected) ? c.colWidth : c.colSize;

    return (
        <section aria-labelledby="canvas-title" className="flex min-w-0 flex-col gap-4 rounded-card border border-line bg-surface p-5 shadow-elev-xs max-sm:p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <h2 id="canvas-title" className="m-0 text-h4 text-ink">
                    {c.canvasTitle}
                </h2>
                <Tabs value={sample ? 'sample' : 'variables'} onValueChange={(v) => onSample(v === 'sample')} variant="segment" label={c.canvasTitle}>
                    <TabList>
                        <Tab value="variables">{c.showVariables}</Tab>
                        <Tab value="sample">{c.showSample}</Tab>
                    </TabList>
                </Tabs>
            </div>

            <div className="rounded-card bg-muted p-3 sm:p-6">
                <div ref={canvasRef} role="group" aria-label={c.canvasLabel} className="relative aspect-[1.414] w-full overflow-hidden border border-line bg-surface [container-type:size]">
                    <Background file={background} url={bundledBackground} />
                    {showDefault ? <DefaultLook positions={values.positions} /> : null}
                    {privateBackground && !background ? (
                        <span className="pointer-events-none absolute right-[2.8cqh] top-[2.8cqh] inline-flex items-center gap-1.5 rounded-pill bg-surface/95 px-2.5 py-1 text-caption text-ink-2 shadow-elev-xs">
                            <ImageOff aria-hidden="true" size={14} />
                            {c.privateBackground}
                        </span>
                    ) : null}
                    {FIELD_NAMES.map((name) => (
                        <FieldItem
                            key={name}
                            name={name}
                            position={values.positions[name]}
                            text={fieldText(name, { sample, values })}
                            selected={selected === name}
                            onSelect={onSelect}
                            onMove={onMove}
                            canvasRef={canvasRef}
                            signatureFile={signatureFile}
                        />
                    ))}
                </div>
            </div>

            <div className="flex flex-wrap items-end gap-3">
                <p className="m-0 w-full text-body-sm font-medium text-ink sm:w-auto sm:pb-2.5">{selLabel}</p>
                <div className="w-24">
                    <Field label={c.colX} error={errors[`${selected}.x`]}>
                        <Input inputMode="decimal" aria-label={c.xOf(selLabel)} value={sel.x} maxLength={6} onChange={(event) => onPosition(selected, { x: event.target.value })} />
                    </Field>
                </div>
                <div className="w-24">
                    <Field label={c.colY} error={errors[`${selected}.y`]}>
                        <Input inputMode="decimal" aria-label={c.yOf(selLabel)} value={sel.y} maxLength={6} onChange={(event) => onPosition(selected, { y: event.target.value })} />
                    </Field>
                </div>
                <div className="w-24">
                    <Field label={sizeLabel} error={errors[`${selected}.size`]}>
                        <Input inputMode="decimal" aria-label={c.sizeOf(selLabel)} value={sel.size} maxLength={6} onChange={(event) => onPosition(selected, { size: event.target.value })} />
                    </Field>
                </div>
            </div>

            <div className="flex flex-col gap-2">
                <p className="m-0 text-body-sm text-ink-2">{c.mergeTitle}</p>
                <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
                    {c.mergeFields.map((name) => (
                        <li key={name}>
                            <button
                                type="button"
                                aria-pressed={selected === name}
                                onClick={() => onSelect(name)}
                                className={cx(
                                    'rounded-tag border px-2 py-0.5 text-caption transition-colors',
                                    selected === name ? 'border-brand bg-brand-soft text-brand-strong' : 'border-line bg-subtle text-ink-2 ui-hover:border-ink-3',
                                )}
                            >
                                {c.fields[name].token}
                            </button>
                        </li>
                    ))}
                </ul>
            </div>
        </section>
    );
}
