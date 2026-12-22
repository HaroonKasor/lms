'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Pencil, Plus, Search } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, DataTable, Input, Pagination, Select, StatusPill, buttonClasses } from '@/components/ui';
import { QB_ROUTES, listExamSets } from './api';
import { QbTabs } from './parts';
import { q } from './strings';

const PAGE_SIZE = 20;
const STATUSES = ['', 'draft', 'published', 'archived'];
const SET_TONE = { draft: 'neutral', published: 'success', archived: 'neutral' };

export function parseSetQuery(params) {
    const page = Number(params.get('page'));
    const course = String(params.get('course') || '');
    return {
        q: String(params.get('q') || '').slice(0, 100),
        status: STATUSES.includes(params.get('status')) ? params.get('status') : '',
        course: /^\d{1,12}$/.test(course) ? course : '',
        page: Number.isInteger(page) && page > 0 ? page : 1,
    };
}

/**
 * ชุดข้อสอบ — quizzes that draw from the banks. The endpoint returns every
 * set the caller may manage (instructors: their own courses), so search,
 * filters and paging run here and live in the URL.
 */
export default function ExamSetList({ user }) {
    const router = useRouter();
    const params = useSearchParams();
    const [query, setQuery] = useState(() => parseSetQuery(params));
    const [state, setState] = useState({ status: 'loading', rows: [], error: null });
    const seq = useRef(0);

    const fetchAll = useCallback(() => {
        seq.current += 1;
        const id = seq.current;
        return listExamSets().then((res) => {
            if (id !== seq.current) return;
            if (res.ok && Array.isArray(res.data?.items)) setState({ status: 'ready', rows: res.data.items, error: null });
            else setState({ status: 'error', rows: [], error: res.error?.message || null });
        });
    }, []);
    const load = () => {
        setState((prev) => ({ ...prev, status: 'loading', error: null }));
        fetchAll();
    };
    useEffect(() => {
        fetchAll();
    }, [fetchAll]);

    useEffect(() => {
        const p = new URLSearchParams({ tab: 'sets' });
        if (query.q.trim()) p.set('q', query.q.trim());
        if (query.status) p.set('status', query.status);
        if (query.course) p.set('course', query.course);
        if (query.page > 1) p.set('page', String(query.page));
        const next = `${QB_ROUTES.banks}?${p}`;
        if (`${window.location.pathname}${window.location.search}` !== next) window.history.replaceState(null, '', next);
    }, [query]);

    const change = (patch) => setQuery((prev) => ({ ...prev, page: 1, ...patch }));
    const courses = useMemo(() => {
        const seen = new Map();
        for (const row of state.rows) if (!seen.has(String(row.courseId))) seen.set(String(row.courseId), row.courseTitle || `#${row.courseId}`);
        return [...seen.entries()].map(([value, label]) => ({ value, label })).sort((a, b) => a.label.localeCompare(b.label, 'th'));
    }, [state.rows]);
    const filtered = useMemo(() => {
        const needle = query.q.trim().toLocaleLowerCase('th');
        return state.rows.filter(
            (row) =>
                (!query.status || row.status === query.status) && (!query.course || String(row.courseId) === query.course) && (!needle || `${row.title} ${row.courseTitle || ''}`.toLocaleLowerCase('th').includes(needle)),
        );
    }, [state.rows, query]);
    const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
    const current = Math.min(query.page, pageCount);
    const rows = filtered.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
    const filtering = Boolean(query.q.trim() || query.status || query.course);
    const clear = () => setQuery({ q: '', status: '', course: '', page: 1 });

    const columns = [
        { key: 'title', header: q.colSet, role: 'primary', width: '34%', cell: (row) => <span className="font-medium text-ink [overflow-wrap:anywhere]">{row.title}</span> },
        { key: 'course', header: q.colCourse, width: '28%', cell: (row) => <span className="line-clamp-2 text-ink-2 [overflow-wrap:anywhere]">{row.courseTitle || '—'}</span> },
        { key: 'questions', header: q.colSetQuestions, width: '12%', align: 'end', cell: (row) => Number(row.questionCount || 0).toLocaleString('th-TH') },
        { key: 'pass', header: q.colPass, width: '12%', align: 'end', cell: (row) => `${Number(row.passingScore || 0).toLocaleString('th-TH')}%` },
        { key: 'status', header: q.colStatus, role: 'status', width: '14%', cell: (row) => <StatusPill tone={SET_TONE[row.status] || 'neutral'}>{q.setStatus[row.status] || row.status}</StatusPill> },
    ];
    const addButton = (size) => (
        <Link href={QB_ROUTES.newSet} className={buttonClasses({ size })}>
            <Plus aria-hidden="true" size={size === 'sm' ? 16 : 18} />
            {q.addSet}
        </Link>
    );

    return (
        <AdminShell user={user} title={q.title} activeHref={QB_ROUTES.banks} actions={addButton()}>
            <QbTabs current="sets" />
            <DataTable
                toolbar={
                    <>
                        <div className="w-full lg:w-[354px] lg:shrink-0">
                            <Input type="search" leadingIcon={Search} aria-label={q.setsSearch} placeholder={q.setsSearch} value={query.q} maxLength={100} onChange={(e) => change({ q: e.target.value })} />
                        </div>
                        <div className="min-w-0 sm:min-w-[200px] sm:max-w-[280px]">
                            <Select aria-label={q.colCourse} prefix={`${q.course}:`} options={[{ value: '', label: q.filterAll }, ...courses]} value={query.course} onChange={(v) => change({ course: v })} />
                        </div>
                        <div className="min-w-0 sm:min-w-[160px]">
                            <Select
                                aria-label={q.colStatus}
                                prefix={q.filterStatus}
                                options={STATUSES.map((s) => ({ value: s, label: s ? q.setStatus[s] : q.filterAll }))}
                                value={query.status}
                                onChange={(v) => change({ status: v })}
                            />
                        </div>
                        <Button variant="ghost" size="sm" className="sm:ml-auto" disabled={!filtering} onClick={clear}>
                            {q.clearFilters}
                        </Button>
                    </>
                }
                label={q.setsTable}
                columns={columns}
                rows={rows}
                rowLabel={(row) => row.title}
                onRowClick={(row) => router.push(QB_ROUTES.set(row.id))}
                status={state.status}
                errorTitle={q.setsError}
                errorMessage={state.error}
                onRetry={load}
                isFiltered={filtering}
                emptyTitle={q.setsEmpty}
                emptyAction={addButton('sm')}
                noResultsTitle={q.setsNoResults(query.q.trim())}
                noResultsAction={
                    <Button size="sm" variant="secondary" onClick={clear}>
                        {q.clearFilters}
                    </Button>
                }
                rowMenu={(row) => [{ label: q.edit, icon: Pencil, onSelect: () => router.push(QB_ROUTES.set(row.id)) }]}
                skeletonRows={4}
                footer={
                    state.status === 'ready' && filtered.length > 0 ? (
                        <Pagination page={current} pageSize={PAGE_SIZE} total={filtered.length} unit={q.unitSets} onPageChange={(page) => setQuery((prev) => ({ ...prev, page }))} />
                    ) : null
                }
            />
        </AdminShell>
    );
}
