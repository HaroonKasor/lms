'use client';

import Link from 'next/link';
import AdminShell from '@/components/shells/AdminShell';
import { ProgressBar, buttonClasses } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { CourseStatusPill } from '@/components/admin/courses/badges';
import { courseStatus } from '@/components/admin/courses/rows';
import { ROUTES, getDashboard, getMyCourses } from './api';
import { Legend, RangeSelect, TopCourses, TrendBody, useRange } from './AdminDashboard';
import { myCourseRows, num } from './model';
import { Card, CardEmpty, CardError, SkeletonRows, useWidget } from './parts';
import { d } from './strings';

function Stat({ label, value, loading }) {
    return (
        <div className="flex min-w-0 flex-col-reverse gap-1 px-6 py-5 max-sm:px-4">
            <dt className="text-body-sm text-ink-2">{label}</dt>
            <dd className="m-0 text-[2rem] font-semibold leading-[2.625rem] text-ink tabular-nums">
                {loading ? <span className="inline-block h-8 w-16 animate-pulse rounded-tag bg-muted align-middle motion-reduce:animate-none" /> : value}
            </dd>
        </div>
    );
}

/**
 * I1 instructor home (Figma 349:32685): only their own courses and learners
 * (the dashboard API and the course list are scoped on the server).
 * "ไม่ได้เข้าเรียนเกิน 14 วัน" and the follow-up learner list need a
 * last-activity field no API returns yet (reported); the strip shows the
 * scoped dashboard numbers instead.
 */
export default function InstructorDashboard({ user, initialRange }) {
    const session = useSessionGuard();
    const { check } = session;
    const [range, setRange] = useRange(initialRange);
    const dash = useWidget(() => getDashboard(range), { check, key: range });
    const courses = useWidget(() => getMyCourses(), { check });

    const kpis = dash.data?.kpis || {};
    const list = Array.isArray(courses.data?.courses) ? courses.data.courses : [];
    const rows = myCourseRows(list, dash.data?.topCourses);
    const fmt = (value) => num(value).toLocaleString('th-TH');
    const dashLoading = dash.status === 'loading';

    let table;
    if (courses.status === 'loading') table = <SkeletonRows rows={4} />;
    else if (courses.status === 'error') table = <CardError message={courses.error || d.myCoursesError} onRetry={courses.reload} />;
    else if (!rows.length) table = <CardEmpty>{d.myCoursesEmpty}</CardEmpty>;
    else {
        table = (
            <ul aria-label={d.myCoursesLabel} className="m-0 list-none p-0">
                <li aria-hidden="true" className="hidden grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,0.8fr)_minmax(0,1.6fr)_auto] gap-4 bg-subtle px-5 py-2.5 text-caption font-medium text-ink-2 md:grid">
                    <span>{d.colCourse}</span>
                    <span>{d.colStatus}</span>
                    <span>{d.colLearners}</span>
                    <span>{d.colCompleted}</span>
                    <span>{d.colRate}</span>
                    <span className="w-16" />
                </li>
                {rows.map((row) => (
                    <li
                        key={row.id}
                        className="grid grid-cols-1 gap-2 border-t border-line-subtle px-5 py-3.5 text-body md:grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)_minmax(0,0.9fr)_minmax(0,0.8fr)_minmax(0,1.6fr)_auto] md:items-center md:gap-4"
                    >
                        <span className="min-w-0 break-words font-medium text-ink">{row.title}</span>
                        <span>
                            <CourseStatusPill status={courseStatus(row.course)} />
                        </span>
                        <span className="text-ink tabular-nums">
                            <span className="text-ink-2 md:sr-only">{d.colLearners} </span>
                            {dashLoading ? '…' : fmt(row.enrolments)}
                        </span>
                        <span className="text-ink tabular-nums">
                            <span className="text-ink-2 md:sr-only">{d.colCompleted} </span>
                            {dashLoading ? '…' : fmt(row.completions)}
                        </span>
                        <span className="flex items-center gap-3">
                            <ProgressBar value={row.rate} label={`${d.colRate} ${row.title}`} className="min-w-0 flex-1" />
                            <span className="w-10 text-right text-body-sm text-ink-2 tabular-nums">{row.rate}%</span>
                        </span>
                        <Link href={ROUTES.learnerStatus(row.id)} aria-label={d.learnersOf(row.title)} className={buttonClasses({ variant: 'ghost', size: 'sm' })}>
                            {d.learners}
                        </Link>
                    </li>
                ))}
            </ul>
        );
    }

    return (
        <AdminShell user={user} title={d.instructorTitle} actions={<RangeSelect value={range} onChange={setRange} />}>
            <dl className="m-0 grid grid-cols-2 divide-line-subtle overflow-hidden rounded-card border border-line bg-surface shadow-elev-xs lg:grid-cols-4 lg:divide-x [&>*]:border-line-subtle max-lg:[&>*:nth-child(-n+2)]:border-b max-lg:[&>*:nth-child(odd)]:border-r">
                <Stat label={d.kpiMyCourses} value={fmt(list.length)} loading={courses.status === 'loading'} />
                <Stat label={d.kpiActive} value={fmt(kpis.activeLearners)} loading={dashLoading} />
                <Stat label={d.kpiEnrolments} value={fmt(kpis.enrolments)} loading={dashLoading} />
                <Stat label={d.kpiCompletions} value={fmt(kpis.completions)} loading={dashLoading} />
            </dl>
            {dash.status === 'error' ? <CardError message={dash.error || d.loadError} onRetry={dash.reload} /> : null}

            <Card title={d.myCoursesTitle} titleId="my-courses-title">
                {table}
            </Card>

            <div className="grid grid-cols-1 gap-4 xl:grid-cols-[minmax(0,1.9fr)_minmax(0,1fr)]">
                <Card title={d.chartTitle} titleId="trend-title" extra={<Legend />}>
                    <TrendBody widget={dash} />
                </Card>
                <TopCourses widget={dash} titleId="top-title" />
            </div>
            {session.dialog}
        </AdminShell>
    );
}
