'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Award, Ban, CalendarClock, CircleX, ExternalLink, ListChecks, Play, RotateCcw } from 'lucide-react';
import { Button, Cover, Menu, ProgressBar, StatusPill, buttonClasses, cx } from '@/components/ui';
import { relativeDay, thaiDate, thaiRange } from './dates';
import { URGENT_DAYS, certificateHref, continueHref, courseHref, daysLeft, resultsHref, rowActions } from './rows';
import { m } from './strings';

function progressText(row) {
    const { done, total } = row.lessons;
    if (row.tab === 'completed') return m.completedPercent;
    const parts = [m.percent(row.progress)];
    if (total) parts.push(total - done === 1 ? m.lessonsLeft(1) : m.lessonOf(Math.min(total, done + 1), total));
    return parts.join(' · ');
}

function InfoLines({ row, now }) {
    const round = m.roundLine(row.round?.name, thaiRange(row.window.start, row.window.end));
    let sub = null;
    if (row.tab === 'learning') sub = row.lastActivityAt && (row.startedAt || row.progress > 0) ? m.lastActive(relativeDay(row.lastActivityAt, now)) : m.notStarted;
    else if (row.tab === 'completed') sub = row.certificate ? m.certificateIssued : row.hasCertificateOption ? m.certificatePending : m.noCertificate;
    else if (row.tab === 'pending') sub = row.enrolledAt ? m.requestedOn(thaiDate(row.enrolledAt)) : null;
    return (
        <>
            {round ? <p className="m-0 text-body-sm font-medium text-ink-2">{round}</p> : null}
            {sub ? <p className="m-0 text-body-sm text-ink-3">{sub}</p> : null}
        </>
    );
}

function StatusCell({ row }) {
    if (row.tab === 'pending') return <StatusPill tone="warning">{m.pendingApproval}</StatusPill>;
    if (row.status === 'SUSPENDED') return <StatusPill tone="danger" icon={Ban}>{m.suspendedStatus}</StatusPill>;
    if (row.tab === 'cancelled') return <StatusPill tone="neutral" icon={CircleX}>{m.cancelledStatus}</StatusPill>;
    const completed = row.tab === 'completed';
    return (
        <div className="flex w-full flex-col gap-2">
            <ProgressBar value={row.progress} height={8} tone={completed ? 'success' : 'brand'} label={m.progressLabel(row.title)} />
            <p className={cx('m-0 text-body-sm', completed ? 'font-medium text-success-ink' : 'text-ink-2 tabular-nums')}>{progressText(row)}</p>
        </div>
    );
}

function DateCell({ row, now }) {
    let label;
    let value;
    let urgent = null;
    if (row.tab === 'learning') {
        label = m.roundEnds;
        value = row.window.end ? thaiDate(row.window.end) : m.noEnd;
        const left = daysLeft(row, now);
        if (left !== null && left <= URGENT_DAYS) urgent = left < 0 ? m.ended : m.daysLeft(left);
    } else if (row.tab === 'completed') {
        label = m.completedOn;
        value = thaiDate(row.completedAt || row.certificate?.issuedAt) || '–';
    } else if (row.tab === 'pending') {
        label = m.roundLabel;
        value = row.window.start ? m.startsOn(thaiDate(row.window.start)) : m.noEnd;
    } else {
        label = m.enrolledLabel;
        value = thaiDate(row.enrolledAt) || '–';
    }
    return (
        <div className="flex min-w-0 flex-col gap-1">
            <span className="text-caption text-ink-3">{label}</span>
            <span className={cx('text-body font-medium tabular-nums', urgent ? 'text-danger-ink' : 'text-ink')}>{value}</span>
            {urgent ? <span className="text-caption font-medium text-danger-ink">{urgent}</span> : null}
        </div>
    );
}

function PrimaryAction({ row, kind, onCancel }) {
    const sr = <span className="sr-only"> {row.title}</span>;
    if (kind === 'continue') {
        return (
            <Link href={continueHref(row)} className={buttonClasses({ variant: 'primary', pill: true })}>
                <Play aria-hidden="true" size={16} />
                {m.continue}
                {sr}
            </Link>
        );
    }
    if (kind === 'notStarted') {
        // The window has not opened: the player would refuse, so the button
        // stays visible but disabled and says when learning starts.
        return (
            <Button variant="secondary" pill disabled leadingIcon={CalendarClock}>
                {m.startsOn(thaiDate(row.window.start))}
                {sr}
            </Button>
        );
    }
    if (kind === 'certificate') {
        return (
            <Link href={certificateHref(row)} className={buttonClasses({ variant: 'secondary', pill: true })}>
                <Award aria-hidden="true" size={16} />
                {m.viewCertificate}
                {sr}
            </Link>
        );
    }
    if (kind === 'withdraw') {
        return (
            <Button variant="secondary" pill onClick={() => onCancel(row)}>
                {m.withdrawRequest}
                {sr}
            </Button>
        );
    }
    return (
        <Link href={courseHref(row)} className={buttonClasses({ variant: 'secondary', pill: true })}>
            {m.viewCourse}
            {sr}
        </Link>
    );
}

/**
 * One course in B2.2 (475:14889): cover · title / round / last activity ·
 * progress · round end · actions. At 1280+ it is one line; below that the
 * same cells stack into a card, with the status at the top right (§8).
 */
export default function CourseRow({ row, now, onCancel }) {
    const router = useRouter();
    const actions = rowActions(row, now);
    const menuItems = actions.menu.map((key, index) => {
        if (key === 'separator') return { type: 'separator', key: `sep-${index}` };
        if (key === 'course') return { key, label: m.viewCourse, icon: ExternalLink, onSelect: () => router.push(courseHref(row)) };
        if (key === 'results') return { key, label: m.viewResults, icon: ListChecks, onSelect: () => router.push(resultsHref(row)) };
        if (key === 'rewatch') return { key, label: m.rewatch, icon: RotateCcw, onSelect: () => router.push(continueHref(row)) };
        return { key, label: m.cancelEnrolment, icon: CircleX, tone: 'danger', onSelect: () => onCancel(row) };
    });
    const showPill = row.tab === 'pending' || row.tab === 'cancelled';

    return (
        <li className="flex flex-col gap-4 border-t border-line-subtle px-4 py-4 first:border-t-0 sm:px-6 sm:py-5 xl:flex-row xl:items-center xl:gap-6">
            {showPill ? (
                <div className="-mb-2 flex justify-end xl:hidden">
                    <StatusCell row={row} />
                </div>
            ) : null}
            <div className="flex min-w-0 flex-1 items-start gap-4 xl:items-center xl:gap-6">
                <Cover src={row.coverUrl} sizes="160px" className="h-[68px] w-[120px] shrink-0 rounded-control-sm sm:h-[90px] sm:w-40" />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <h3 className="m-0 line-clamp-2 min-w-0 text-h4 text-ink">{row.title}</h3>
                    <InfoLines row={row} now={now} />
                </div>
            </div>

            {/* Phone: progress, then date | actions. 640–1279: progress | date | actions. 1280+: cells join the row. */}
            <div
                className={cx(
                    'grid min-w-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-4 xl:contents',
                    showPill ? 'sm:grid-cols-[minmax(0,1fr)_auto]' : 'sm:grid-cols-[minmax(0,1fr)_150px_auto] sm:gap-6',
                )}
            >
                <div className={cx('col-span-2 min-w-0 sm:col-span-1 xl:w-[220px] xl:shrink-0', showPill && 'hidden xl:block')}>
                    <StatusCell row={row} />
                </div>
                <div className="min-w-0 xl:w-[168px] xl:shrink-0">
                    <DateCell row={row} now={now} />
                </div>
                <div className="flex items-center justify-end gap-2 xl:w-[170px] xl:shrink-0">
                    <PrimaryAction row={row} kind={actions.primary.kind} onCancel={onCancel} />
                    {menuItems.length ? (
                        <Menu
                            label={m.rowMenu(row.title)}
                            items={menuItems}
                            variant="outline"
                        />
                    ) : null}
                </div>
            </div>
        </li>
    );
}
