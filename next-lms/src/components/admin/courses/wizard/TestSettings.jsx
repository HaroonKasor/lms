'use client';

import { Plus, TriangleAlert, X } from 'lucide-react';
import { Button, Field, FieldError, Input, Select, Switch, cx } from '@/components/ui';
import { FieldGrid } from '@/components/admin/common/FormCard';
import { bandsWithMin, uncoveredRanges } from '../form';
import { c } from '../strings';
import { fieldId } from './fields';

const MAX_BANDS = 20;

/** A bordered sub-panel inside the การประเมิน card: switch + title header, body when on. */
export function TogglePanel({ id, label, checked, onCheckedChange, disabled, children }) {
    return (
        <div className={cx('rounded-panel border border-line', checked ? 'bg-surface' : 'bg-subtle')}>
            <div className={cx('flex min-h-12 items-center px-4 py-3', checked && 'border-b border-line-subtle')}>
                <Switch id={id} checked={checked} onCheckedChange={onCheckedChange} disabled={disabled} label={<span className="text-body font-semibold text-ink">{label}</span>} />
            </div>
            {checked ? <div className="flex flex-col gap-4 p-4">{children}</div> : null}
        </div>
    );
}

function NumberField({ label, keyName, value, error, onChange, max }) {
    return (
        <Field id={fieldId(keyName)} label={label} required error={error}>
            <Input
                inputMode="numeric"
                value={value}
                maxLength={max ? String(max).length + 2 : 6}
                onChange={(event) => onChange(event.target.value.replace(/[^\d.]/g, ''))}
                className="tabular-nums"
            />
        </Field>
    );
}

/**
 * Pre-test / post-test settings (Figma step 2 "การประเมิน"): exam set,
 * attempts (post only), time limit, warning time, pass mark, four switches,
 * and for the post-test the grade bands table.
 */
export default function TestSettings({ prefix, test, errors, update, quizOptions, post = false }) {
    const set = (key) => (value) => update(`${prefix}.${key}`, value);
    const err = (key) => errors[`${prefix}.${key}`];
    return (
        <>
            <Field id={fieldId(`${prefix}.examSetId`)} label={c.examSet} required error={err('examSetId')}>
                <Select options={quizOptions} value={test.examSetId} onChange={set('examSetId')} placeholder={quizOptions.length ? c.examSetPlaceholder : c.examSetNone} disabled={quizOptions.length === 0 && !test.examSetId} />
            </Field>
            <FieldGrid cols={post ? 4 : 3}>
                {post ? <NumberField label={c.attempts} keyName={`${prefix}.attempts`} value={test.attempts} error={err('attempts')} onChange={set('attempts')} max={100} /> : null}
                <NumberField label={c.timeLimit} keyName={`${prefix}.timeLimitMin`} value={test.timeLimitMin} error={err('timeLimitMin')} onChange={set('timeLimitMin')} max={1440} />
                <NumberField label={c.warningTime} keyName={`${prefix}.warningTimeMin`} value={test.warningTimeMin} error={err('warningTimeMin')} onChange={set('warningTimeMin')} max={1440} />
                <NumberField label={c.passMark} keyName={`${prefix}.passMark`} value={test.passMark} error={err('passMark')} onChange={set('passMark')} max={100} />
            </FieldGrid>
            <div className="grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
                <Switch checked={test.showAnswers} onCheckedChange={set('showAnswers')} label={c.showAnswers} />
                <Switch checked={test.shuffleQuestions} onCheckedChange={set('shuffleQuestions')} label={c.shuffleQuestions} />
                <Switch checked={test.showFeedback} onCheckedChange={set('showFeedback')} label={c.showFeedback} />
                <Switch checked={test.shuffleAnswers} onCheckedChange={set('shuffleAnswers')} label={c.shuffleAnswers} />
            </div>
            {post ? <GradeBands bands={test.gradeBands} error={err('gradeBands')} onChange={set('gradeBands')} keyName={`${prefix}.gradeBands`} /> : null}
        </>
    );
}

/**
 * "ระดับผลการสอบ": each band's minimum is the previous maximum + 1 (shown,
 * never typed, as the API requires); a range nobody covers is called out.
 */
function GradeBands({ bands, error, onChange, keyName }) {
    const rows = bandsWithMin(bands);
    const uncovered = uncoveredRanges(bands);
    const setRow = (index, patch) => onChange(bands.map((band, i) => (i === index ? { ...band, ...patch } : band)));
    const errorId = `${fieldId(keyName)}-error`;
    return (
        <div id={`${fieldId(keyName)}-group`} className="flex flex-col gap-2.5">
            <h4 className="m-0 text-body-sm font-semibold text-ink">{c.gradeBands}</h4>
            {rows.length > 0 ? (
                <div className="overflow-clip rounded-panel border border-line">
                    <div className="hidden grid-cols-[minmax(0,1fr)_96px_96px_40px] gap-3 bg-subtle px-3 py-2 text-caption font-medium text-ink-3 sm:grid">
                        <span>{c.bandName}</span>
                        <span>{c.bandMin}</span>
                        <span>{c.bandMax}</span>
                        <span className="sr-only">{c.bandRemove('')}</span>
                    </div>
                    <ul className="m-0 flex list-none flex-col gap-2 p-3">
                        {rows.map((band, index) => (
                            <li key={index} className="grid grid-cols-[minmax(0,1fr)_72px_72px_36px] items-center gap-2 sm:grid-cols-[minmax(0,1fr)_96px_96px_40px] sm:gap-3">
                                <Input
                                    id={index === 0 ? fieldId(keyName) : undefined}
                                    aria-label={`${c.bandName} ${index + 1}`}
                                    aria-describedby={error ? errorId : undefined}
                                    invalid={Boolean(error)}
                                    value={band.name}
                                    maxLength={191}
                                    onChange={(event) => setRow(index, { name: event.target.value })}
                                />
                                <Input aria-label={`${c.bandMin} ${index + 1}`} value={String(band.min)} disabled readOnly className="tabular-nums" />
                                <Input
                                    aria-label={`${c.bandMax} ${index + 1}`}
                                    aria-describedby={error ? errorId : undefined}
                                    invalid={Boolean(error)}
                                    inputMode="numeric"
                                    value={band.max}
                                    maxLength={3}
                                    onChange={(event) => setRow(index, { max: event.target.value.replace(/\D/g, '') })}
                                    className="tabular-nums"
                                />
                                <Button variant="ghost" size="sm" icon={X} aria-label={c.bandRemove(band.name)} onClick={() => onChange(bands.filter((_, i) => i !== index))} />
                            </li>
                        ))}
                    </ul>
                </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <Button variant="secondary" size="sm" leadingIcon={Plus} disabled={bands.length >= MAX_BANDS} onClick={() => onChange([...bands, { name: '', max: '' }])}>
                    {c.bandAdd}
                </Button>
                {uncovered.length > 0 && !error ? (
                    <p className="m-0 inline-flex items-center gap-1.5 text-body-sm text-warn-ink">
                        <TriangleAlert aria-hidden="true" size={14} className="shrink-0 text-warn-icon" />
                        {c.bandUncovered(uncovered.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', '))}
                    </p>
                ) : null}
            </div>
            <FieldError id={errorId}>{error}</FieldError>
        </div>
    );
}
