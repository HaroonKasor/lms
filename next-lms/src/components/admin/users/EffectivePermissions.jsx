'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { KeyRound, Users } from 'lucide-react';
import { ErrorState, Skeleton, Switch } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { buildCategories } from '@/components/admin/groups/permissions/matrix';
import { categoryLabel, moduleLabel, p } from '@/components/admin/groups/permissions/strings';
import { getUserPermissions } from './api';
import { attributions, hasAccess, normaliseModules } from './effective';

/**
 * RBAC/SourceChip (parts 604:67098): role = built-in baseline (key icon),
 * group = a group that grants it (users icon, blue), inactive = a disabled
 * group (faded, grants nothing).
 */
export function SourceChip({ kind = 'group', children }) {
    const Icon = kind === 'role' ? KeyRound : Users;
    return (
        <span
            className={cx(
                'inline-flex max-w-full items-center gap-1 rounded-tag py-[3px] pl-1.5 pr-2 text-caption font-medium',
                kind === 'role' && 'bg-muted text-ink-2',
                kind === 'group' && 'bg-info-soft text-info-ink',
                kind === 'inactive' && 'border border-line bg-subtle text-ink-disabled',
            )}
        >
            <Icon aria-hidden="true" size={12} className="shrink-0" />
            <span className="min-w-0 truncate">{children}</span>
        </span>
    );
}

function chipLabel(chip) {
    const name = chip.kind === 'role' ? p.sourceRole(p.role[chip.role] || chip.role || '') : chip.name || '';
    if (chip.dimension === 'read') return p.sourceRead(name);
    if (chip.dimension === 'write') return p.sourceWrite(name);
    return name;
}

const GRID = 'md:grid md:grid-cols-[minmax(0,2.2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,2.6fr)] md:items-center md:gap-4';

/**
 * "สิทธิ์ที่มีผล" card (Figma R3.1 610:71577, phone M2 612:74175): per module,
 * what the user may read and change, and which source gives it. Owner
 * decision: the right-column card of the user page.
 */
export default function EffectivePermissions({ userId, check }) {
    const [state, setState] = useState({ status: 'loading', modules: [], error: null });
    const [onlyGranted, setOnlyGranted] = useState(true);
    const seq = useRef(0);

    const fetchPermissions = useCallback(() => {
        seq.current += 1;
        const mine = seq.current;
        return getUserPermissions(userId).then((result) => {
            if (mine !== seq.current || check?.(result)) return;
            if (result.ok) setState({ status: 'ready', modules: normaliseModules(result.data), error: null });
            else setState({ status: 'error', modules: [], error: result.error?.message || null });
        });
    }, [check, userId]);

    const load = useCallback(() => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchPermissions();
    }, [fetchPermissions]);

    useEffect(() => {
        fetchPermissions();
    }, [fetchPermissions]);

    const total = state.modules.length;
    const granted = state.modules.filter(hasAccess).length;
    const categories = useMemo(() => {
        const shown = onlyGranted ? state.modules.filter(hasAccess) : state.modules;
        return buildCategories(shown);
    }, [onlyGranted, state.modules]);

    return (
        <section className="min-w-0 overflow-hidden rounded-card border border-line bg-surface shadow-elev-xs" aria-labelledby="effective-title">
            <div className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 border-b border-line-subtle px-6 py-3 max-sm:px-4">
                <h2 id="effective-title" className="m-0 min-w-0 flex-1 text-body-lg font-medium text-ink">
                    {p.effectiveTitle}
                </h2>
                {state.status === 'ready' ? (
                    <span className="text-body-sm text-ink-2 tabular-nums">
                        <span className="max-sm:hidden">{p.effectiveCount(granted, total)}</span>
                        <span className="sm:hidden">{p.effectiveCountShort(granted, total)}</span>
                    </span>
                ) : null}
                <div className="max-sm:basis-full">
                    <Switch checked={onlyGranted} onCheckedChange={(checked) => setOnlyGranted(Boolean(checked))} label={p.onlyGranted} disabled={state.status !== 'ready'} />
                </div>
            </div>

            {state.status === 'loading' ? (
                <div aria-busy="true" className="flex flex-col gap-3 px-6 py-5 max-sm:px-4">
                    {[0, 1, 2, 3, 4].map((i) => (
                        <Skeleton key={i} height={20} />
                    ))}
                </div>
            ) : state.status === 'error' ? (
                <ErrorState title={p.effectiveError} message={state.error} onRetry={load} retryLabel={p.retry} />
            ) : categories.length === 0 ? (
                <p className="m-0 px-6 py-10 text-center text-body text-ink-2">{p.effectiveEmpty}</p>
            ) : (
                <div role="table" aria-labelledby="effective-title">
                    <div role="rowgroup" className="max-md:sr-only">
                        <div role="row" className={cx(GRID, 'bg-subtle px-6 py-2.5 text-caption font-medium text-ink-3')}>
                            <span role="columnheader">{p.colModule}</span>
                            <span role="columnheader">{p.colRead}</span>
                            <span role="columnheader">{p.colWrite}</span>
                            <span role="columnheader">{p.colSource}</span>
                        </div>
                    </div>
                    {categories.map((category) => (
                        <div role="rowgroup" key={category.key} aria-label={categoryLabel(category.key)}>
                            <div role="row" className="border-t border-line-subtle bg-subtle px-6 py-2 text-caption text-ink-3 max-sm:px-4">
                                <span role="rowheader" aria-colspan={4}>
                                    {categoryLabel(category.key)}
                                </span>
                            </div>
                            {category.modules.map((module) => (
                                <ModuleLine key={module.key} module={module} />
                            ))}
                        </div>
                    ))}
                </div>
            )}
        </section>
    );
}

function ModuleLine({ module }) {
    const chips = attributions(module);
    return (
        <div role="row" className={cx(GRID, 'flex flex-col gap-1.5 border-t border-line-subtle px-6 py-3 max-sm:px-4')}>
            <span role="rowheader" className="min-w-0 break-words text-body font-medium text-ink">
                {moduleLabel(module.key)}
            </span>
            <span role="cell" className="text-body text-ink">
                <span className="mr-1.5 text-body-sm text-ink-3 md:hidden">{p.colRead}</span>
                <span className={module.read === 'none' ? 'text-ink-3' : ''}>{p.scope[module.read]}</span>
                <span className="ml-4 mr-1.5 text-body-sm text-ink-3 md:hidden">{p.colWrite}</span>
                <span className={cx('md:hidden', module.write === 'none' && 'text-ink-3')}>{p.scope[module.write]}</span>
            </span>
            <span role="cell" className={cx('text-body max-md:hidden', module.write === 'none' ? 'text-ink-3' : 'text-ink')}>
                {p.scope[module.write]}
            </span>
            <span role="cell" className="flex min-w-0 flex-wrap gap-1.5">
                {chips.map((chip, index) => (
                    <SourceChip key={`${chip.kind}-${chip.groupId ?? chip.role}-${chip.dimension || ''}-${index}`} kind={chip.kind}>
                        {chipLabel(chip)}
                    </SourceChip>
                ))}
            </span>
        </div>
    );
}
