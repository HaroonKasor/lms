'use client';

import { useEffect, useMemo, useState } from 'react';
import Link from 'next/link';
import { Award, ClipboardList, Search } from 'lucide-react';
import { Button, EmptyState, ErrorState, Select, Tab, TabList, TabPanel, Tabs, buttonClasses } from '@/components/ui';
import Skeleton from '@/components/ui/Skeleton';
import { cx } from '@/components/ui/cx';
import { apiFetch } from '@/lib/client/apiFetch';
import { CONTAINER } from '@/components/catalog/layoutClasses';
import CertificateTile from './CertificateTile';
import { beYear, filterCertificates, splitCertificates } from './certUtils';
import { c } from './strings';

/** B3.1 / B3.1b / B3.2: my certificates with course and path tabs. */
export default function CertificatesView({ fetcher = apiFetch }) {
    const [state, setState] = useState({ status: 'loading', certificates: [], pending: [], error: null });
    const [kind, setKind] = useState('course');
    const [year, setYear] = useState('');
    const [courseId, setCourseId] = useState('');
    const [origin] = useState(() => (typeof window === 'undefined' ? '' : window.location.origin));
    const [attempt, setAttempt] = useState(0);

    useEffect(() => {
        let alive = true;
        fetcher('/api/certificates').then((result) => {
            if (!alive) return;
            if (result.ok) setState({ status: 'ready', ...splitCertificates(result.data), error: null });
            else setState({ status: 'error', certificates: [], pending: [], error: result.error?.message || null });
        });
        return () => {
            alive = false;
        };
    }, [fetcher, attempt]);

    const load = () => {
        setState((s) => ({ ...s, status: 'loading' }));
        setAttempt((n) => n + 1);
    };

    const counts = useMemo(
        () => ({
            course: state.certificates.filter((cert) => cert.kind === 'course').length,
            path: state.certificates.filter((cert) => cert.kind === 'path').length,
        }),
        [state.certificates],
    );
    const ofKind = state.certificates.filter((cert) => cert.kind === kind);
    const years = [...new Set(ofKind.map((cert) => beYear(cert.issuedAt)).filter(Boolean))].sort((a, b) => b - a);
    const courses = kind === 'course' ? [...new Map(ofKind.filter((cert) => cert.courseId).map((cert) => [cert.courseId, cert.title])).entries()] : [];
    const shown = filterCertificates(state.certificates, { kind, year, courseId });

    const switchKind = (next) => {
        setKind(next);
        setYear('');
        setCourseId('');
    };

    return (
        <div className={cx(CONTAINER, 'flex flex-col gap-6 pb-16 pt-6 sm:pb-[88px] sm:pt-10')}>
            <h1 className="m-0 text-h2 text-ink sm:text-h1">{c.title}</h1>

            <Tabs value={kind} onValueChange={switchKind} label={c.tabsLabel}>
                <TabList className="gap-2">
                    {[
                        ['course', c.tabCourse],
                        ['path', c.tabPath],
                    ].map(([value, label]) => (
                        <Tab key={value} value={value} className="gap-2 px-1 sm:px-2">
                            {label}
                            {state.status === 'ready' ? (
                                <span className={cx('inline-flex min-w-5 justify-center rounded-pill px-1.5 text-caption tabular-nums', kind === value ? 'bg-brand-soft text-brand-strong' : 'bg-muted text-ink-2')}>
                                    {counts[value]}
                                </span>
                            ) : null}
                        </Tab>
                    ))}
                </TabList>
                <TabPanel value={kind} className="flex flex-col gap-6 pt-6">

            {state.status === 'ready' && kind === 'course' && state.pending.length ? (
                <ul className="m-0 flex list-none flex-col gap-2 p-0">
                    {state.pending.map((item) => (
                        <li key={item.courseId} className="flex flex-wrap items-center gap-x-3 gap-y-2 rounded-control-sm border border-warn bg-warn-soft px-4 py-3">
                            <ClipboardList aria-hidden="true" size={18} className="shrink-0 text-warn-icon" />
                            <p className="m-0 min-w-0 flex-1 text-body text-ink">
                                <span className="font-semibold">{c.pendingTitle}</span>
                                <span className="text-ink-2"> · {item.courseName}</span>
                            </p>
                            <Link
                                href={`/courses/${item.courseId}/questionnaire`}
                                aria-label={c.pendingFor(item.courseName)}
                                className={buttonClasses({ variant: 'secondary', size: 'sm', pill: true })}
                            >
                                {c.pendingAction}
                            </Link>
                        </li>
                    ))}
                </ul>
            ) : null}

            {state.status === 'loading' ? (
                <CertificatesSkeleton />
            ) : state.status === 'error' ? (
                <ErrorState title={c.error} message={state.error} onRetry={load} retryLabel={c.retry} />
            ) : ofKind.length === 0 ? (
                <EmptyState
                    icon={Award}
                    title={kind === 'course' ? c.empty : c.emptyPath}
                    className="rounded-control border border-line py-14"
                    action={
                        <Link href="/my-courses" className={buttonClasses({ variant: 'primary', size: 'md', pill: true })}>
                            {c.goLearn}
                        </Link>
                    }
                />
            ) : (
                <>
                    <div className="flex flex-wrap items-center gap-3">
                        <div className="w-[150px] max-sm:flex-1">
                            <Select
                                aria-label={c.yearFilter}
                                prefix={c.yearPrefix}
                                options={[{ value: '', label: c.all }, ...years.map((y) => ({ value: String(y), label: String(y) }))]}
                                value={year}
                                onChange={setYear}
                                className="[&>button]:rounded-pill"
                            />
                        </div>
                        {kind === 'course' ? (
                            <div className="w-[220px] max-sm:flex-1">
                                <Select
                                    aria-label={c.courseFilter}
                                    prefix={c.coursePrefix}
                                    options={[{ value: '', label: c.all }, ...courses.map(([id, title]) => ({ value: String(id), label: title }))]}
                                    value={courseId}
                                    onChange={setCourseId}
                                    className="[&>button]:rounded-pill"
                                />
                            </div>
                        ) : null}
                        <p className="m-0 text-body-sm text-ink-2 tabular-nums max-sm:w-full sm:ml-auto" aria-live="polite">
                            {c.showing(shown.length)}
                        </p>
                    </div>
                    {shown.length ? (
                        <ul className="m-0 grid list-none grid-cols-1 gap-6 p-0 sm:grid-cols-2 lg:grid-cols-3">
                            {shown.map((cert) => (
                                <li key={cert.code} className="min-w-0">
                                    <CertificateTile cert={cert} origin={origin} />
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <EmptyState
                            icon={Search}
                            title={c.noMatch}
                            className="rounded-control border border-line py-12"
                            action={
                                <Button
                                    variant="secondary"
                                    pill
                                    onClick={() => {
                                        setYear('');
                                        setCourseId('');
                                    }}
                                >
                                    {c.clearFilters}
                                </Button>
                            }
                        />
                    )}
                </>
            )}
                </TabPanel>
            </Tabs>
        </div>
    );
}

function CertificatesSkeleton() {
    return (
        <div role="status" aria-busy="true" aria-label={c.loading} className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {Array.from({ length: 3 }, (_, i) => (
                <div key={i} className="flex flex-col gap-3 rounded-control-sm border border-line bg-surface p-4">
                    <Skeleton height={180} rounded="rounded-tag" className="w-full" />
                    <Skeleton width="70%" height={18} />
                    <Skeleton width="50%" height={12} />
                    <Skeleton width="60%" height={12} />
                    <Skeleton width={180} height={32} rounded="rounded-pill" />
                </div>
            ))}
        </div>
    );
}
