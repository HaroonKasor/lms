'use client';

import { Check } from 'lucide-react';
import { cx, colorTransition, focusRing } from './cx';
import { t } from './strings';

/**
 * Wizard steps (Figma course wizard 501:60805, "Stepper" 495:57061 / 492:59931):
 * 28px circles — done = blue with a check, current = blue with the number,
 * upcoming = white with border/input, error = a red dot on the circle.
 * Connector 64×2, blue after a done step. Vertical under 640px.
 *
 * steps: [{ id, label, status: 'done' | 'current' | 'upcoming' | 'error' }]
 * `onStepClick(id)` makes steps clickable; `canSelect(step)` limits which
 * (default: every step that is not upcoming).
 */
export default function Stepper({ steps = [], onStepClick, canSelect, label = t.steps, className }) {
    const allowed = canSelect || ((step) => step.status !== 'upcoming');
    return (
        <nav aria-label={label} className={cx('min-w-0', className)}>
            <ol className="m-0 flex list-none flex-col gap-3 p-0 sm:flex-row sm:flex-wrap sm:items-center">
                {steps.map((step, index) => {
                    const isCurrent = step.status === 'current';
                    const isDone = step.status === 'done';
                    const isError = step.status === 'error';
                    const clickable = Boolean(onStepClick) && !isCurrent && allowed(step);
                    const circle = (
                        <span
                            aria-hidden="true"
                            className={cx(
                                'relative inline-flex size-7 shrink-0 items-center justify-center rounded-pill text-body-sm font-medium',
                                isDone || isCurrent || isError ? 'bg-brand text-on-brand' : 'border border-line-input bg-surface text-ink-2',
                            )}
                        >
                            {isDone ? <Check size={16} strokeWidth={2.5} /> : index + 1}
                            {isError ? (
                                <span className="absolute -top-[3px] left-5 size-2.5 rounded-pill border-2 border-surface bg-danger" />
                            ) : null}
                        </span>
                    );
                    const text = (
                        <span
                            className={cx(
                                'text-body',
                                isCurrent || isError ? 'font-semibold text-ink' : 'font-medium text-ink-2',
                            )}
                        >
                            {step.label}
                            {isDone ? <span className="sr-only"> ({t.stepDone})</span> : null}
                            {isError ? <span className="sr-only"> ({t.stepError})</span> : null}
                        </span>
                    );
                    return (
                        <li key={step.id} className="flex items-center gap-3" aria-current={isCurrent ? 'step' : undefined}>
                            {clickable ? (
                                <button
                                    type="button"
                                    onClick={() => onStepClick(step.id)}
                                    className={cx(
                                        'relative -m-1 inline-flex min-h-11 cursor-pointer items-center gap-2 rounded-control-sm p-1 sm:min-h-0',
                                        colorTransition,
                                        focusRing,
                                        'ui-hover:[&>span:last-child]:text-ink',
                                    )}
                                >
                                    {circle}
                                    {text}
                                </button>
                            ) : (
                                <span className="inline-flex items-center gap-2">
                                    {circle}
                                    {text}
                                </span>
                            )}
                            {index < steps.length - 1 ? (
                                <span
                                    aria-hidden="true"
                                    className={cx('hidden h-0.5 w-16 shrink-0 rounded-pill sm:block', isDone ? 'bg-brand' : 'bg-line')}
                                />
                            ) : null}
                        </li>
                    );
                })}
            </ol>
        </nav>
    );
}
