'use client';

import { useId, useRef, useState } from 'react';
import { Check, ChevronDown, ChevronRight, Eye, Lock, Minus } from 'lucide-react';
import { Badge } from '@/components/ui';
import { colorTransition, cx, focusRing } from '@/components/ui/cx';
import { COLUMNS, READ_ONLY_MODULES, ariaChecked, buildCategories, categoryState, grantedCount, setLevel, toggleCategory } from './matrix';
import { categoryLabel, levelLabel, moduleLabel, p } from './strings';

/**
 * Group permission matrix (Figma R2.1 608:69262, parts 604:67022).
 *
 * - One card per category; the header is a tri-state checkbox
 *   (WAI-ARIA APG "Checkbox (Mixed-State)": role=checkbox, aria-checked
 *   true / false / mixed) plus a fold button with aria-expanded.
 * - One row per module: a radio group (WAI-ARIA APG "Radio Group"): one Tab
 *   stop, arrow keys move and select, levels the module does not offer are
 *   drawn as "—" and skipped.
 * - Rows changed since the last save are tinted.
 * - `locked` (ADMINISTRATOR, R2.5) and `readOnly` draw the same matrix
 *   without any way to change it.
 * - `unknownGrants` (codes this screen does not know) sit in a read-only
 *   "อื่น ๆ" card; they are sent back unchanged by the caller.
 */
export default function PermissionMatrix({ modules, base, draft, onChange, locked = false, readOnly = false, unknownGrants = {} }) {
    const categories = buildCategories(modules);
    const frozen = locked || readOnly;
    const [open, setOpen] = useState(() => {
        const initial = {};
        categories.forEach((category, index) => {
            initial[category.key] = locked ? index < 2 : index === 0 || grantedCount(category.modules, draft) > 0;
        });
        return initial;
    });
    const unknown = Object.entries(unknownGrants || {}).sort(([a], [b]) => a.localeCompare(b));

    return (
        <div className="flex flex-col gap-3">
            {categories.map((category) => (
                <CategoryCard
                    key={category.key}
                    category={category}
                    base={base}
                    draft={draft}
                    open={open[category.key] !== false}
                    onToggleOpen={() => setOpen((prev) => ({ ...prev, [category.key]: !(prev[category.key] !== false) }))}
                    onChange={onChange}
                    locked={locked}
                    frozen={frozen}
                />
            ))}
            {unknown.length ? <OtherCard entries={unknown} /> : null}
        </div>
    );
}

function CategoryCard({ category, base, draft, open, onToggleOpen, onChange, locked, frozen }) {
    const bodyId = useId();
    const name = categoryLabel(category.key);
    const state = categoryState(category.modules, draft);
    const count = grantedCount(category.modules, draft);
    return (
        <section className="overflow-hidden rounded-panel border border-line bg-surface" aria-label={name}>
            <div className="flex items-center gap-3 bg-subtle pl-4">
                <TriCheck state={state} locked={locked} disabled={frozen} label={p.toggleCategory(name)} onToggle={() => onChange(toggleCategory(draft, category.modules))} />
                <button
                    type="button"
                    aria-expanded={open}
                    aria-controls={bodyId}
                    onClick={onToggleOpen}
                    className={cx('flex min-h-12 min-w-0 flex-1 cursor-pointer items-center gap-3 border-0 bg-transparent py-3 pr-4 text-left', focusRing)}
                >
                    <span className="min-w-0 flex-1 truncate text-body font-semibold text-ink">{name}</span>
                    <span className={cx('text-body-sm font-medium tabular-nums', count > 0 && !locked ? 'text-info-ink' : 'text-ink-3')}>{p.count(count, category.modules.length)}</span>
                    {open ? <ChevronDown aria-hidden="true" size={18} className="shrink-0 text-ink-icon" /> : <ChevronRight aria-hidden="true" size={18} className="shrink-0 text-ink-icon" />}
                </button>
            </div>
            <div id={bodyId} hidden={!open}>
                {category.modules.map((module) => (
                    <ModuleRow
                        key={module.key}
                        module={module}
                        value={draft[module.key] || 'off'}
                        changed={!frozen && (base[module.key] || 'off') !== (draft[module.key] || 'off')}
                        locked={locked}
                        frozen={frozen}
                        onSelect={(level) => onChange(setLevel(draft, module, level))}
                    />
                ))}
            </div>
        </section>
    );
}

/** RBAC/TriCheck: on (check), mixed (dash), off (empty); locked = grey check. */
function TriCheck({ state, locked, disabled, label, onToggle }) {
    const filled = state !== 'off';
    return (
        <button
            type="button"
            role="checkbox"
            aria-checked={ariaChecked(state)}
            aria-label={label}
            aria-disabled={disabled || undefined}
            onClick={() => !disabled && onToggle()}
            className={cx(
                'relative inline-flex size-[18px] shrink-0 items-center justify-center rounded-tag border p-0',
                focusRing,
                colorTransition,
                disabled ? 'cursor-not-allowed' : 'cursor-pointer',
                locked ? 'border-ink-3 bg-ink-3 text-on-brand' : filled ? 'border-brand bg-brand text-on-brand ui-hover:bg-brand-strong' : 'border-line-input bg-surface ui-hover:border-ink-3',
            )}
        >
            {state === 'mixed' ? <Minus aria-hidden="true" size={12} strokeWidth={3} /> : filled ? <Check aria-hidden="true" size={12} strokeWidth={3} /> : null}
        </button>
    );
}

function ModuleRow({ module, value, changed, locked, frozen, onSelect }) {
    const labelId = useId();
    const name = moduleLabel(module.key);
    return (
        <div
            className={cx(
                'grid grid-cols-1 items-center gap-2.5 border-t border-line-subtle px-4 py-3 sm:grid-cols-[minmax(6rem,1fr)_minmax(0,32.75rem)] sm:gap-4 sm:py-2.5',
                changed ? 'bg-brand-soft' : 'bg-surface',
            )}
        >
            <span id={labelId} className={cx('min-w-0 break-words text-body font-medium text-ink', !(module.key in p.module) && 'font-code text-body-sm')}>
                {name}
            </span>
            <LevelPicker module={module} value={value} labelledBy={labelId} locked={locked} frozen={frozen} onSelect={onSelect} />
        </div>
    );
}

/** RBAC/LevelOption ×4 in a track: a WAI-ARIA radio group. */
export function LevelPicker({ module, value, labelledBy, locked = false, frozen = false, onSelect }) {
    const refs = useRef({});
    const offered = COLUMNS.filter((level) => module.levels.includes(level));
    const current = offered.includes(value) ? value : 'off';

    const move = (from, step) => {
        const index = offered.indexOf(from);
        const next = offered[(index + step + offered.length) % offered.length];
        if (!next) return;
        if (!frozen) onSelect(next);
        refs.current[next]?.focus();
    };

    const onKeyDown = (event, level) => {
        if (event.key === 'ArrowRight' || event.key === 'ArrowDown') {
            event.preventDefault();
            move(level, 1);
        } else if (event.key === 'ArrowLeft' || event.key === 'ArrowUp') {
            event.preventDefault();
            move(level, -1);
        } else if (event.key === 'Home' || event.key === 'End') {
            event.preventDefault();
            const target = event.key === 'Home' ? offered[0] : offered[offered.length - 1];
            if (!frozen) onSelect(target);
            refs.current[target]?.focus();
        } else if (event.key === ' ' || event.key === 'Enter') {
            event.preventDefault();
            if (!frozen) onSelect(level);
        }
    };

    return (
        <div
            role="radiogroup"
            aria-labelledby={labelledBy}
            aria-readonly={frozen || undefined}
            className="grid grid-cols-2 gap-0.5 rounded-control bg-muted p-[3px] sm:grid-cols-4"
        >
            {COLUMNS.map((level) => {
                const label = levelLabel(module.key, level, READ_ONLY_MODULES);
                if (!offered.includes(level)) {
                    return (
                        <span key={level} aria-hidden="true" className="flex h-8 min-w-0 items-center justify-center px-2 text-body-sm text-ink-3">
                            {p.unsupported}
                        </span>
                    );
                }
                const checked = level === current;
                let look;
                if (locked) look = checked ? 'bg-surface font-medium text-ink shadow-elev-xs' : 'text-ink-disabled';
                else if (checked) look = level === 'off' ? 'bg-surface font-medium text-ink shadow-elev-xs' : 'bg-brand font-medium text-on-brand shadow-elev-xs';
                else look = cx('text-ink-2', !frozen && 'ui-hover:bg-hover ui-hover:text-ink');
                return (
                    <button
                        key={level}
                        ref={(node) => {
                            refs.current[level] = node;
                        }}
                        type="button"
                        role="radio"
                        aria-checked={checked}
                        tabIndex={checked ? 0 : -1}
                        onClick={() => !frozen && onSelect(level)}
                        onKeyDown={(event) => onKeyDown(event, level)}
                        className={cx(
                            'flex h-8 min-w-0 items-center justify-center rounded-control-sm border-0 px-2 text-center text-body-sm',
                            focusRing,
                            colorTransition,
                            frozen ? 'cursor-default' : 'cursor-pointer',
                            look,
                        )}
                    >
                        <span className="truncate">{label}</span>
                    </button>
                );
            })}
        </div>
    );
}

/** "อื่น ๆ": grants this screen does not know, read-only (spec §7.2). */
function OtherCard({ entries }) {
    return (
        <section className="overflow-hidden rounded-panel border border-line bg-surface" aria-label={p.other}>
            <div className="flex min-h-12 items-center gap-3 bg-subtle px-4 py-3">
                <Lock aria-hidden="true" size={18} className="shrink-0 text-ink-icon" />
                <span className="min-w-0 flex-1 truncate text-body font-semibold text-ink">{p.other}</span>
                <Badge icon={Eye}>{p.otherReadOnly}</Badge>
                <span className="text-body-sm text-ink-3 tabular-nums">{entries.length}</span>
            </div>
            <ul className="m-0 list-none p-0">
                {entries.map(([key, level]) => (
                    <li key={key} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line-subtle px-4 py-2.5">
                        <span className="min-w-0 flex-1 break-all font-code text-caption text-ink-2">{key}</span>
                        <span className="inline-flex h-8 w-32 items-center justify-center rounded-control-sm border border-line bg-surface px-2 text-body-sm text-ink-2">
                            {p.level[level] || level}
                        </span>
                    </li>
                ))}
            </ul>
        </section>
    );
}
