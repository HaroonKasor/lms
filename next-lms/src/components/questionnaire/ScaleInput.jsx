'use client';

import { forwardRef } from 'react';
import { cx, colorTransition } from '@/components/ui/cx';
import { qs } from './strings';

/**
 * 1–5 scale (Figma L2.1 281:338): end labels beside five 44px circles.
 * Native radios, so arrow keys move the choice and Tab enters/leaves the
 * group. The end labels are read with the first and last value.
 * `firstRef` points at the first radio, for focusing a missing answer.
 */
const ScaleInput = forwardRef(function ScaleInput({ name, value, onChange, minLabel, maxLabel, labelledBy, describedBy, invalid }, firstRef) {
    return (
        <div
            role="radiogroup"
            aria-labelledby={labelledBy}
            aria-describedby={describedBy}
            aria-invalid={invalid || undefined}
            className="flex flex-wrap items-center gap-x-3 gap-y-2"
        >
            {minLabel ? (
                <span aria-hidden="true" className="text-caption text-ink-3 max-sm:order-2 max-sm:mr-auto">
                    {minLabel}
                </span>
            ) : null}
            <div className="flex items-center gap-3 max-sm:order-1 max-sm:w-full max-sm:justify-between max-sm:gap-0">
                {[1, 2, 3, 4, 5].map((n) => {
                    const checked = value === n;
                    const label = n === 1 ? minLabel : n === 5 ? maxLabel : '';
                    return (
                        <label
                            key={n}
                            className={cx(
                                'relative inline-flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-pill border text-body font-semibold tabular-nums',
                                colorTransition,
                                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus has-[:focus-visible]:outline-solid',
                                checked
                                    ? 'border-brand bg-brand text-on-brand'
                                    : 'border-line-input bg-surface text-ink-2 ui-hover:border-ink-3',
                            )}
                        >
                            <input
                                ref={n === 1 ? firstRef : undefined}
                                type="radio"
                                name={name}
                                value={n}
                                checked={checked}
                                onChange={() => onChange(n)}
                                aria-label={qs.scaleValue(n, label)}
                                className="absolute inset-0 m-0 cursor-pointer appearance-none rounded-pill opacity-0"
                            />
                            <span aria-hidden="true">{n}</span>
                        </label>
                    );
                })}
            </div>
            {maxLabel ? (
                <span aria-hidden="true" className="text-caption text-ink-3 max-sm:order-3">
                    {maxLabel}
                </span>
            ) : null}
        </div>
    );
});

export default ScaleInput;
