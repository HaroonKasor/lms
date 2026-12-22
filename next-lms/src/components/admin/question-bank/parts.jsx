'use client';

import Link from 'next/link';
import { StatusPill } from '@/components/ui';
import { cx, focusRing } from '@/components/ui/cx';
import { QB_ROUTES } from './api';
import { q } from './strings';

/** "คลังข้อสอบ | ชุดข้อสอบ" switch under the page title (two pages of one area). */
export function QbTabs({ current }) {
    const item = (key, href, label) => (
        <Link
            href={href}
            aria-current={current === key ? 'page' : undefined}
            className={cx('inline-flex h-9 items-center rounded-pill px-4 text-body font-medium', focusRing, current === key ? 'bg-surface text-ink shadow-elev-xs' : 'text-ink-2 ui-hover:text-ink')}
        >
            {label}
        </Link>
    );
    return (
        <nav aria-label={q.title} className="inline-flex w-fit gap-1 rounded-pill bg-muted p-1">
            {item('banks', QB_ROUTES.banks, q.tabBanks)}
            {item('sets', QB_ROUTES.sets, q.tabSets)}
        </nav>
    );
}

const DIFF_TONE = { easy: 'success', medium: 'info', hard: 'warning' };
export function DifficultyPill({ value }) {
    return <StatusPill tone={DIFF_TONE[value] || 'neutral'}>{q.difficulty[value] || value}</StatusPill>;
}

export function BankStatusPill({ value }) {
    return <StatusPill tone={value === 'archived' ? 'neutral' : 'success'}>{q.status[value] || value}</StatusPill>;
}

export function shortDate(value) {
    const date = value ? new Date(value) : null;
    if (!date || Number.isNaN(date.getTime())) return '—';
    return date.toLocaleDateString('th-TH', { day: 'numeric', month: 'short', year: '2-digit' });
}
