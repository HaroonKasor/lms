'use client';

import { useId } from 'react';
import { Checkbox, RadioGroup, Switch, cx } from '@/components/ui';
import { ArrowButton } from './parts';
import { c } from './strings';

/**
 * Filter rail (Figma B1.1 472:14545): titled groups split by a divider with a
 * 20px gap, "ล้างตัวกรอง →" at the end. The desktop rail and the phone drawer
 * render this same component; only `value` / `onChange` differ (live URL vs a
 * draft applied on "ใช้ตัวกรอง").
 *
 * Groups follow what GET /api/catalog/courses can filter: category (in the
 * drawer; the desktop page has the chip row instead), level, format, free.
 */
export default function FilterRail({ value, facets, onChange, onToggleCategory, onClear, showCategories = false, className }) {
    const levelOptions = [
        { value: '', label: c.withCount(c.allLevels, facets.levelTotal) },
        ...facets.levels.map((item) => ({
            value: item.id,
            label: c.withCount(c.levels[item.id] || item.id, item.count),
            disabled: item.count === 0 && value.level !== item.id,
        })),
    ];
    const formatOptions = [
        { value: '', label: c.withCount(c.allFormats, facets.formatTotal) },
        ...facets.formats.map((item) => ({
            value: item.id,
            label: c.withCount(c.formats[item.id] || item.id, item.count),
            disabled: item.count === 0 && value.format !== item.id,
        })),
    ];

    const groups = [];
    if (showCategories && facets.categories.length) {
        groups.push(
            <CheckGroup key="category" title={c.filterCategory}>
                {facets.categories.map((cat) => (
                    <Checkbox
                        key={cat.id}
                        label={c.withCount(cat.name, cat.count)}
                        checked={value.categories.includes(cat.id)}
                        onChange={() => onToggleCategory(cat.id)}
                    />
                ))}
            </CheckGroup>,
        );
    }
    groups.push(
        <RadioGroup
            key="level"
            label={c.filterLevel}
            labelClassName={GROUP_TITLE}
            options={levelOptions}
            value={value.level}
            onChange={(level) => onChange({ level })}
        />,
    );
    if (facets.formats.length > 1 || value.format) {
        groups.push(
            <RadioGroup
                key="format"
                label={c.filterFormat}
                labelClassName={GROUP_TITLE}
                options={formatOptions}
                value={value.format}
                onChange={(format) => onChange({ format })}
            />,
        );
    }
    groups.push(<FreeToggle key="free" checked={value.free} onChange={(free) => onChange({ free })} />);

    return (
        <div className={cx('flex flex-col', className)}>
            {groups.map((group, index) => (
                <div key={group.key} className={cx('pb-5', index > 0 && 'border-t border-line-subtle pt-5')}>
                    {group}
                </div>
            ))}
            {onClear ? (
                <div className="border-t border-line-subtle pt-5">
                    <ArrowButton onClick={onClear}>{c.clearFilters}</ArrowButton>
                </div>
            ) : null}
        </div>
    );
}

/** Body/Default SemiBold group title (Figma 472:14547), 12px above the first option. */
const GROUP_TITLE = 'mb-1.5 text-body font-semibold text-ink';

function CheckGroup({ title, children }) {
    const id = useId();
    return (
        <div role="group" aria-labelledby={id} className="flex flex-col gap-3 max-sm:gap-0">
            <span id={id} className="mb-0.5 text-body font-semibold text-ink">
                {title}
            </span>
            {children}
        </div>
    );
}

/** "Toggle row" (472:14579): label left, switch right. */
function FreeToggle({ checked, onChange }) {
    const titleId = useId();
    const switchId = useId();
    return (
        <div role="group" aria-labelledby={titleId} className="flex flex-col gap-3">
            <span id={titleId} className="text-body font-semibold text-ink">
                {c.filterPrice}
            </span>
            <div className="flex min-h-[22px] items-center justify-between gap-3 max-sm:min-h-11">
                <label htmlFor={switchId} className="cursor-pointer text-body text-ink">
                    {c.freeOnly}
                </label>
                <Switch id={switchId} checked={checked} onCheckedChange={onChange} />
            </div>
        </div>
    );
}
