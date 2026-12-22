'use client';

import { useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { ChevronDown, CircleCheck, ExternalLink, ImageIcon, Lock, Trash2, Upload } from 'lucide-react';
import { Button, Dropzone, Field, FieldError, Input, Select, Skeleton, cx } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { FieldGrid, FormCard } from '@/components/admin/common/FormCard';
import { TYPE_META } from '../badges';
import { MEDIA_ADMIN_READY, ROUTES } from '../api';
import { c } from '../strings';
import { fieldId } from './fields';
import { coverUrlFor } from '@/lib/course-authoring/cover-url';

const TYPE_ORDER = ['MEDIA', 'EXAM', 'CLASSROOM', 'TINCAN'];
export const COVER_ACCEPT = 'image/png,image/jpeg,image/webp';
export const COVER_MAX = 4 * 1024 * 1024;

/**
 * Course type cards (Figma "Type options"): radio semantics, 4 across.
 * TinCan is shown locked (not enabled in this installation). In edit mode an
 * EXAM course locks every other type, and other courses cannot become EXAM
 * (spec: switching rules).
 */
function TypePicker({ value, onChange, lockedTypes, error }) {
    const groupRef = useRef(null);
    const pickable = TYPE_ORDER.filter((type) => !lockedTypes.has(type));
    const onKeyDown = (event) => {
        const keys = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 };
        if (!(event.key in keys) || pickable.length === 0) return;
        event.preventDefault();
        const index = Math.max(0, pickable.indexOf(value));
        const next = pickable[(index + keys[event.key] + pickable.length) % pickable.length];
        onChange(next);
        groupRef.current?.querySelector(`[data-type="${next}"]`)?.focus();
    };
    const errorId = error ? `${fieldId('type')}-error` : undefined;
    return (
        <div className="flex flex-col gap-2">
            <div
                ref={groupRef}
                id={`${fieldId('type')}-group`}
                role="radiogroup"
                aria-label={c.cardType}
                aria-required="true"
                aria-invalid={error ? true : undefined}
                aria-describedby={errorId}
                onKeyDown={onKeyDown}
                className="grid grid-cols-2 gap-3 md:grid-cols-4"
            >
                {TYPE_ORDER.map((type, index) => {
                    const Icon = TYPE_META[type].icon;
                    const locked = lockedTypes.has(type);
                    const selected = value === type;
                    const tabbable = selected || (!value && index === 0);
                    return (
                        <button
                            key={type}
                            id={index === 0 ? fieldId('type') : undefined}
                            type="button"
                            role="radio"
                            data-type={type}
                            aria-checked={selected}
                            aria-disabled={locked || undefined}
                            tabIndex={tabbable ? 0 : -1}
                            onClick={() => !locked && onChange(type)}
                            className={cx(
                                'relative flex min-h-[104px] flex-col items-start gap-3.5 rounded-panel p-4 text-left',
                                colorTransition,
                                focusRing,
                                selected
                                    ? 'border-2 border-brand bg-brand-soft p-[15px]'
                                    : locked
                                      ? 'cursor-not-allowed border border-line bg-subtle'
                                      : cx('cursor-pointer border bg-surface ui-hover:border-line-strong', error ? 'border-danger-line' : 'border-line'),
                            )}
                        >
                            <span className="flex w-full items-start justify-between">
                                <span className={cx('inline-flex size-9 items-center justify-center rounded-control-sm', selected ? 'bg-brand-tint text-brand-strong' : 'bg-muted', locked && !selected ? 'text-ink-disabled' : !selected && 'text-ink-icon')}>
                                    <Icon aria-hidden="true" size={18} />
                                </span>
                                {selected ? <CircleCheck aria-hidden="true" size={20} className="text-brand" /> : null}
                                {locked ? <Lock aria-hidden="true" size={18} className={selected ? 'text-brand' : 'text-ink-disabled'} /> : null}
                            </span>
                            <span className={cx('text-body font-semibold', selected ? 'text-brand-strong' : locked ? 'text-ink-disabled' : 'text-ink')}>
                                {locked ? <span className="sr-only">{c.typeLockedLabel(c.type[type])}</span> : null}
                                <span aria-hidden={locked || undefined}>{c.type[type]}</span>
                            </span>
                        </button>
                    );
                })}
            </div>
            <FieldError id={errorId}>{error}</FieldError>
        </div>
    );
}

function MediaBinding({ form, update, errors, mediaCourses, usedMediaIds }) {
    const options = (mediaCourses.data || []).map((media) => {
        const used = usedMediaIds.has(String(media.id)) && String(media.id) !== String(form.mediaCourseId);
        return {
            value: String(media.id),
            label: used ? c.mediaUsed(media.title) : c.mediaOption(media.title, media._count?.items ?? 0),
            disabled: used,
        };
    });
    const picked = (mediaCourses.data || []).find((media) => String(media.id) === String(form.mediaCourseId));
    return (
        <FormCard title={c.cardMedia}>
            <Field id={fieldId('mediaCourseId')} label={c.mediaCourse} required error={errors.mediaCourseId}>
                {mediaCourses.status === 'loading' ? (
                    <Skeleton height={40} className="w-full" rounded="rounded-control" />
                ) : (
                    <Select options={options} value={form.mediaCourseId} onChange={(value) => update('mediaCourseId', value)} placeholder={c.mediaPlaceholder} />
                )}
            </Field>
            {picked ? (
                <div className="flex flex-wrap items-center gap-2 rounded-control bg-subtle px-4 py-3 text-body">
                    <Lock aria-hidden="true" size={16} className="shrink-0 text-ink-3" />
                    <span className="text-ink-2">{c.seekRule}</span>
                    <span className="font-medium text-ink">{c.seek[picked.seekPolicy] || c.seek.FREE}</span>
                    {MEDIA_ADMIN_READY ? (
                        <Link href={ROUTES.mediaCourse(picked.id)} className="ml-auto inline-flex items-center gap-1.5 font-medium text-brand-strong ui-hover:text-ink">
                            <ExternalLink aria-hidden="true" size={16} />
                            {c.openMedia}
                        </Link>
                    ) : null}
                </div>
            ) : null}
        </FormCard>
    );
}

/** "หมวดข้อสอบ" tree (Figma L-B2.1b): banks are the main groups, their categories are the choices. */
function ExamCategoryTree({ value, onChange, banks, locked, error }) {
    const [collapsed, setCollapsed] = useState(() => new Set());
    const errorId = error ? `${fieldId('examCategoryKey')}-error` : undefined;
    const known = banks.data?.some((bank) => bank.categories.some((cat) => cat.key === value));
    return (
        <div className="flex flex-col gap-1.5">
            <span id={`${fieldId('examCategoryKey')}-label`} className="inline-flex gap-0.5 text-body-sm font-medium text-ink">
                {c.examCategory}
                <span aria-hidden="true" className="text-danger-ink">*</span>
            </span>
            {banks.status === 'loading' ? (
                <Skeleton height={120} className="w-full" rounded="rounded-panel" />
            ) : (
                <div
                    id={`${fieldId('examCategoryKey')}-group`}
                    role="radiogroup"
                    aria-labelledby={`${fieldId('examCategoryKey')}-label`}
                    aria-required="true"
                    aria-invalid={error ? true : undefined}
                    aria-describedby={errorId}
                    className={cx(
                        'flex flex-col gap-0.5 rounded-panel border p-2',
                        error ? 'border-2 border-danger-line' : 'border-line-input',
                        locked ? 'bg-muted' : 'bg-surface',
                    )}
                >
                    {locked && value && !known ? (
                        <label className="flex min-h-10 items-center gap-3 rounded-control bg-brand-soft px-3 text-body text-ink">
                            <input type="radio" checked readOnly disabled className="m-0 size-4 shrink-0 appearance-none rounded-pill border-[5px] border-ink-disabled bg-muted" />
                            {value}
                        </label>
                    ) : null}
                    {(banks.data || []).length === 0 && !(locked && value) ? <p className="m-0 px-3 py-2 text-body-sm text-ink-3">{c.examEmpty}</p> : null}
                    {(banks.data || []).map((bank) => {
                        const open = !collapsed.has(bank.id);
                        return (
                            <div key={bank.id} className="flex flex-col gap-0.5">
                                <button
                                    type="button"
                                    aria-expanded={open}
                                    onClick={() => setCollapsed((prev) => {
                                        const next = new Set(prev);
                                        if (next.has(bank.id)) next.delete(bank.id);
                                        else next.add(bank.id);
                                        return next;
                                    })}
                                    className={cx('flex min-h-9 cursor-pointer items-center gap-2 rounded-control px-2 text-left text-body text-ink-3', colorTransition, focusRing, 'ui-hover:bg-hover')}
                                >
                                    <ChevronDown aria-hidden="true" size={16} className={cx('shrink-0 transition-transform motion-reduce:transition-none', !open && '-rotate-90')} />
                                    <span className="min-w-0 flex-1 truncate">{bank.title}</span>
                                    <span className="shrink-0 text-caption">{c.examMain}</span>
                                </button>
                                {open
                                    ? bank.categories.map((cat) => {
                                          const checked = value === cat.key;
                                          return (
                                              <label
                                                  key={cat.id}
                                                  className={cx(
                                                      'flex min-h-10 items-center gap-3 rounded-control pl-9 pr-3 text-body',
                                                      checked ? 'bg-brand-soft text-ink' : 'text-ink',
                                                      locked ? 'cursor-not-allowed' : 'cursor-pointer ui-hover:bg-hover',
                                                  )}
                                              >
                                                  <input
                                                      type="radio"
                                                      name="exam-category"
                                                      value={cat.key}
                                                      checked={checked}
                                                      disabled={locked}
                                                      onChange={() => onChange(cat.key)}
                                                      className={cx('m-0 size-4 shrink-0 appearance-none rounded-pill border', locked ? 'cursor-not-allowed border-line bg-muted checked:border-[5px] checked:border-ink-disabled' : 'cursor-pointer border-line-input bg-surface checked:border-[5px] checked:border-brand', focusRing)}
                                                  />
                                                  <span className="min-w-0 truncate">{cat.name}</span>
                                              </label>
                                          );
                                      })
                                    : null}
                            </div>
                        );
                    })}
                </div>
            )}
            <FieldError id={errorId}>{error}</FieldError>
        </div>
    );
}

/** "ภาพปก": 16:9 preview with change / remove, or a dropzone when empty. Uploads at once. */
function CoverCard({ path, previewUrl, uploading, error, onPick, onRemove }) {
    const inputRef = useRef(null);
    // Uploaded covers are private files served by /api/course-covers/… (the API's coverUrl);
    // coverUrlFor maps a stored path to that same URL, or null for anything else.
    const src = previewUrl || coverUrlFor(path);
    return (
        <FormCard title={c.cardCover} id="cw-cover">
            {path || uploading ? (
                <>
                    <div className="relative aspect-video w-full max-w-[420px] overflow-hidden rounded-panel border border-line bg-muted xl:max-w-none">
                        {src ? (
                            <img src={src} alt={c.coverAlt} className="absolute inset-0 size-full object-cover" />
                        ) : (
                            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-ink-3">
                                <ImageIcon aria-hidden="true" size={28} />
                                <span className="text-body-sm">{c.coverStored}</span>
                            </div>
                        )}
                        {src ? (
                            <span className="absolute left-2.5 top-2.5 rounded-pill bg-inverse px-2.5 py-0.5 text-caption font-medium text-on-inverse">{c.coverCrop}</span>
                        ) : null}
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                        <input
                            ref={inputRef}
                            id={fieldId('coverImage')}
                            type="file"
                            accept={COVER_ACCEPT}
                            className="sr-only"
                            tabIndex={-1}
                            onChange={(event) => {
                                const file = event.target.files?.[0];
                                event.target.value = '';
                                if (file) onPick(file);
                            }}
                        />
                        <Button variant="secondary" size="sm" leadingIcon={Upload} loading={uploading} onClick={() => inputRef.current?.click()}>
                            {c.coverChange}
                        </Button>
                        <Button variant="ghost" size="sm" leadingIcon={Trash2} disabled={uploading} onClick={onRemove}>
                            {c.coverRemove}
                        </Button>
                    </div>
                    <FieldError id={`${fieldId('coverImage')}-error`}>{error}</FieldError>
                </>
            ) : (
                <div id={`${fieldId('coverImage')}-group`}>
                    <Dropzone
                        accept={COVER_ACCEPT}
                        acceptLabel={c.coverAccept}
                        maxSize={COVER_MAX}
                        limitText={`${c.coverAccept} · ${c.coverLimit}`}
                        file={null}
                        error={error}
                        onFileChange={(file) => file && onPick(file)}
                    />
                </div>
            )}
        </FormCard>
    );
}

export default function StepBasics({ form, update, errors, lookups, lockedTypes, examLocked, cover }) {
    const categoryOptions = (lookups.categories.data || []).map((cat) => ({ value: String(cat.id), label: cat.name, disabled: !cat.isActive && String(cat.id) !== form.categoryId }));
    return (
        <div className="grid grid-cols-1 items-start gap-5 xl:grid-cols-[minmax(0,1fr)_minmax(280px,372px)]">
            <div className="flex min-w-0 flex-col gap-5">
                <FormCard title={c.cardType} required>
                    <TypePicker value={form.type} onChange={(type) => update('type', type)} lockedTypes={lockedTypes} error={errors.type} />
                </FormCard>

                {form.type === 'MEDIA' ? (
                    <MediaBinding form={form} update={update} errors={errors} mediaCourses={lookups.mediaCourses} usedMediaIds={lookups.usedMediaIds} />
                ) : null}

                {form.type === 'EXAM' ? (
                    <FormCard>
                        <ExamCategoryTree value={form.examCategoryKey} onChange={(key) => update('examCategoryKey', key)} banks={lookups.banks} locked={examLocked} error={errors.examCategoryKey} />
                    </FormCard>
                ) : null}

                <FormCard title={c.cardBasics}>
                    <FieldGrid>
                        <Field id={fieldId('courseCode')} label={c.courseCode} required error={errors.courseCode}>
                            <Input value={form.courseCode} maxLength={100} autoComplete="off" onChange={(event) => update('courseCode', event.target.value)} />
                        </Field>
                        <Field id={fieldId('categoryId')} label={c.category} required error={errors.categoryId}>
                            <Select options={categoryOptions} value={form.categoryId} onChange={(value) => update('categoryId', value)} placeholder={c.categoryPlaceholder} />
                        </Field>
                        <Field id={fieldId('title')} label={c.titleTh} required error={errors.title}>
                            <Input value={form.title} maxLength={255} placeholder={c.titleThPlaceholder} onChange={(event) => update('title', event.target.value)} />
                        </Field>
                        <Field id={fieldId('titleEn')} label={c.titleEn} required error={errors.titleEn}>
                            <Input value={form.titleEn} maxLength={255} lang="en" onChange={(event) => update('titleEn', event.target.value)} />
                        </Field>
                    </FieldGrid>
                </FormCard>
            </div>

            <CoverCard
                path={form.coverImagePath}
                previewUrl={cover.previewUrl}
                uploading={cover.uploading}
                error={errors.coverImage}
                onPick={cover.onPick}
                onRemove={cover.onRemove}
            />
        </div>
    );
}

/** Revokes an object URL when it is replaced or the component unmounts. */
export function useObjectUrl(file) {
    const url = useMemo(() => (file && typeof URL.createObjectURL === 'function' ? URL.createObjectURL(file) : null), [file]);
    useEffect(() => () => {
        if (url) URL.revokeObjectURL(url);
    }, [url]);
    return url;
}
