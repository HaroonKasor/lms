'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { CircleCheck, CircleDot, CircleX, Hourglass, KeyRound, Mail, Pause, Pencil, Play, Trash2, UserCheck } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Avatar, Badge, Breadcrumb, Button, ConfirmDialog, ErrorState, Menu, ProgressBar, Skeleton, StatusPill, buttonClasses, formatThaiDate, useToast } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { toCourseRow } from '@/components/my-courses/rows';
import { ROUTES, listEnrolments, reopenUser, trashUser, updateUser } from './api';
import { ResetLinkDialog, SetPasswordDialog } from './PasswordActions';
import { UserStatusPill } from './parts';
import { canActivate, canSuspend, displayName, errorText, lastLoginText, roleOf, statusOf, updatePayload } from './rows';
import { u } from './strings';
import useUserRecord from './useUserRecord';
import EffectivePermissions, { SourceChip } from './EffectivePermissions';
import { p } from '@/components/admin/groups/permissions/strings';

const ENROL_META = {
    completed: { tone: 'success', icon: CircleCheck },
    learning: { tone: 'info', icon: Hourglass },
    notStarted: { tone: 'neutral', icon: CircleDot },
    pending: { tone: 'warning', icon: Hourglass },
    cancelled: { tone: 'neutral', icon: CircleX },
};

function Card({ title, extra, children, className = '' }) {
    return (
        <section className={`min-w-0 overflow-hidden rounded-card border border-line bg-surface shadow-elev-xs ${className}`}>
            <div className="flex min-h-14 items-center justify-between gap-3 border-b border-line-subtle px-6 py-3 max-sm:px-4">
                <h2 className="m-0 text-body-lg font-medium text-ink">{title}</h2>
                {extra}
            </div>
            {children}
        </section>
    );
}

function Row({ label, children }) {
    return (
        <div className="grid grid-cols-[minmax(auto,7rem)_minmax(0,1fr)] gap-3">
            <dt className="text-body-sm text-ink-2">{label}</dt>
            <dd className="m-0 min-w-0 break-words text-body font-medium text-ink">{children}</dd>
        </div>
    );
}

/**
 * U3 user detail (Figma 301:14791): who, status and role on top; profile and
 * groups on the left, enrolled courses on the right. Login history is not
 * shown: there is no API for it yet (reported).
 */
export default function UserDetail({ user: viewer, userId }) {
    const session = useSessionGuard();
    const record = useUserRecord(userId, session.check);
    const person = record.user;

    let body;
    if (record.status === 'loading') body = <DetailSkeleton />;
    else if (record.status === 'error') {
        body = (
            <div className="rounded-card border border-line bg-surface">
                <ErrorState title={u.loadUserError} message={record.error} onRetry={record.reload} retryLabel={u.retry} />
            </div>
        );
    } else if (record.status === 'notFound' || record.status === 'trashed') {
        body = (
            <div className="flex flex-col items-start gap-4 rounded-card border border-line bg-surface p-6 shadow-elev-xs">
                <p className="m-0 text-body text-ink">{record.status === 'trashed' ? u.trashedLocked : u.notFound}</p>
                <Link href={record.status === 'trashed' ? ROUTES.trash : ROUTES.list} className={buttonClasses({ variant: 'secondary', size: 'sm' })}>
                    {u.back}
                </Link>
            </div>
        );
    } else {
        return <DetailBody key={person.id} viewer={viewer} person={person} groups={record.groups} reload={record.reload} check={session.check} sessionDialog={session.dialog} />;
    }

    return (
        <AdminShell user={viewer} activeHref={ROUTES.list} breadcrumb={<Breadcrumb items={[{ label: u.back, href: ROUTES.list }]} />} title={u.pageTitle}>
            {body}
            {session.dialog}
        </AdminShell>
    );
}

function DetailSkeleton() {
    return (
        <div aria-busy="true" className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
            <Skeleton height={300} className="rounded-card" />
            <Skeleton height={300} className="rounded-card" />
        </div>
    );
}

function DetailBody({ viewer, person, groups, reload, check, sessionDialog }) {
    const router = useRouter();
    const toast = useToast();
    const [dialog, setDialog] = useState(null); // suspend | activate | reopen | delete | password | reset
    const [courses, setCourses] = useState({ status: 'loading', rows: [], error: null });
    const [now] = useState(() => new Date());
    const seq = useRef(0);
    const status = statusOf(person);
    const self = Number(person.id) === Number(viewer?.id);
    const groupByCode = useMemo(() => new Map(groups.map((group) => [group.code, group])), [groups]);

    const fetchCourses = useCallback(() => {
        seq.current += 1;
        const mine = seq.current;
        return listEnrolments(person.id).then((result) => {
            if (mine !== seq.current) return;
            if (check(result)) {
                setCourses({ status: 'error', rows: [], error: null });
                return;
            }
            if (result.ok && Array.isArray(result.data)) {
                setCourses({ status: 'ready', rows: result.data.map((item) => toCourseRow(item)).filter(Boolean), error: null });
            } else setCourses({ status: 'error', rows: [], error: result.error?.message || null });
        });
    }, [person.id, check]);

    useEffect(() => {
        fetchCourses();
    }, [fetchCourses]);

    const retryCourses = () => {
        setCourses({ status: 'loading', rows: [], error: null });
        fetchCourses();
    };

    const close = () => setDialog(null);

    async function act(kind) {
        let result;
        if (kind === 'suspend' || kind === 'activate') result = await updateUser(person.id, updatePayload(person, { status: kind === 'suspend' ? 'suspended' : 'active' }));
        else if (kind === 'reopen') result = await reopenUser(person.id);
        else result = await trashUser(person.id);
        if (check(result)) {
            close();
            return;
        }
        if (!result.ok) {
            toast.error(errorText(result));
            return;
        }
        toast.success({ suspend: u.suspended(1), activate: u.activated(1), reopen: u.reopened, delete: u.deleted }[kind]);
        close();
        if (kind === 'delete') router.push(ROUTES.list);
        else reload();
    }

    const statusAction = (() => {
        if (self) return null;
        if (status === 'closed') return { kind: 'reopen', label: u.menuReopen, icon: UserCheck };
        if (canActivate(person)) return { kind: 'activate', label: u.menuActivate, icon: Play };
        if (canSuspend(person)) return { kind: 'suspend', label: u.menuSuspend, icon: Pause };
        return null;
    })();

    const name = displayName(person);
    const enrolKey = (row) => (row.tab === 'learning' && !row.progress ? 'notStarted' : row.tab);

    const menuItems = [
        ...(status !== 'closed' ? [{ label: u.sendResetLink, icon: Mail, onSelect: () => setDialog('reset') }] : []),
        ...(self ? [] : [{ label: u.menuDelete, icon: Trash2, tone: 'danger', onSelect: () => setDialog('delete') }]),
    ];
    if (menuItems.length === 2) menuItems.splice(1, 0, { type: 'separator' });

    const title = (
        <span className="inline-flex min-w-0 flex-wrap items-center gap-3">
            <Avatar src={person.avatar || null} name={name} size="lg" />
            <span className="min-w-0 break-words">{name}</span>
            <UserStatusPill user={person} />
            <Badge>{u.role[roleOf(person)]}</Badge>
        </span>
    );

    const actions = (
        <>
            {status !== 'closed' ? (
                <Link href={ROUTES.edit(person.id)} className={buttonClasses({ variant: 'secondary' })}>
                    <Pencil aria-hidden="true" size={18} />
                    {u.menuEdit}
                </Link>
            ) : null}
            {status !== 'closed' ? (
                <Button variant="secondary" leadingIcon={KeyRound} onClick={() => setDialog('password')}>
                    {u.setPassword}
                </Button>
            ) : null}
            {statusAction ? (
                <Button variant="secondary" leadingIcon={statusAction.icon} onClick={() => setDialog(statusAction.kind)}>
                    {statusAction.label}
                </Button>
            ) : null}
            {menuItems.length ? <Menu label={u.moreActions} variant="outline" items={menuItems} /> : null}
        </>
    );

    return (
        <AdminShell user={viewer} activeHref={ROUTES.list} breadcrumb={<Breadcrumb items={[{ label: u.back, href: ROUTES.list }]} />} title={title} actions={actions}>
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,8fr)]">
                <div className="flex min-w-0 flex-col gap-6">
                    <Card title={u.detailTitle}>
                        <dl className="m-0 flex flex-col gap-3 px-6 py-5 max-sm:px-4">
                            <Row label={u.username}>
                                <span className="font-code">{person.username}</span>
                            </Row>
                            <Row label={u.email}>{person.email}</Row>
                            <Row label={u.phone}>{person.phone || u.never}</Row>
                            <Row label={u.roleLabel}>{u.role[roleOf(person)]}</Row>
                            <Row label={u.colLastLogin}>{lastLoginText(person.updatedAt, now)}</Row>
                        </dl>
                    </Card>
                    <Card title={u.groupsTitle}>
                        <div className="flex flex-wrap gap-2 px-6 py-5 max-sm:px-4">
                            {(person.groups || []).length ? (
                                person.groups.map((code) => {
                                    const group = groupByCode.get(code);
                                    const name = group?.name || code;
                                    return group?.isActive === false ? (
                                        <SourceChip key={code} kind="inactive">
                                            {p.inactive(name)}
                                        </SourceChip>
                                    ) : (
                                        <SourceChip key={code}>{name}</SourceChip>
                                    );
                                })
                            ) : (
                                <p className="m-0 text-body text-ink-2">{u.groupsEmpty}</p>
                            )}
                        </div>
                    </Card>
                </div>

                <div className="flex min-w-0 flex-col gap-6">
                <EffectivePermissions userId={person.id} check={check} />

                <Card title={u.coursesTitle} extra={courses.status === 'ready' ? <span className="text-body-sm text-ink-2 tabular-nums">{u.coursesCount(courses.rows.length)}</span> : null}>
                    {courses.status === 'loading' ? (
                        <div aria-busy="true" className="flex flex-col gap-3 px-6 py-5">
                            {[0, 1, 2].map((i) => (
                                <Skeleton key={i} height={20} />
                            ))}
                        </div>
                    ) : courses.status === 'error' ? (
                        <ErrorState title={u.coursesError} message={courses.error} onRetry={retryCourses} retryLabel={u.retry} />
                    ) : courses.rows.length === 0 ? (
                        <p className="m-0 px-6 py-10 text-center text-body text-ink-2">{u.coursesEmpty}</p>
                    ) : (
                        <ul className="m-0 list-none p-0">
                            <li aria-hidden="true" className="hidden grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1.1fr)] gap-4 bg-subtle px-6 py-2.5 text-caption font-medium text-ink-2 md:grid">
                                <span>{u.colCourse}</span>
                                <span>{u.colEnrolledAt}</span>
                                <span>{u.colProgress}</span>
                                <span>{u.colStatus}</span>
                            </li>
                            {courses.rows.map((row) => {
                                const key = enrolKey(row);
                                const meta = ENROL_META[key] || ENROL_META.learning;
                                return (
                                    <li
                                        key={row.id}
                                        className="grid grid-cols-1 gap-2 border-t border-line-subtle px-6 py-3.5 max-sm:px-4 md:grid-cols-[minmax(0,2.4fr)_minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1.1fr)] md:items-center md:gap-4"
                                    >
                                        <span className="min-w-0 break-words text-body text-ink">{row.title}</span>
                                        <span className="text-body-sm text-ink-2 tabular-nums">{formatThaiDate(row.enrolledAt) || u.never}</span>
                                        <span className="flex items-center gap-3">
                                            <ProgressBar value={row.progress} label={`${u.colProgress} ${row.title}`} className="min-w-0 flex-1" />
                                            <span className="w-10 text-right text-body-sm text-ink-2 tabular-nums">{row.progress}%</span>
                                        </span>
                                        <span>
                                            <StatusPill tone={meta.tone} icon={meta.icon}>
                                                {u.enrolment[key]}
                                            </StatusPill>
                                        </span>
                                    </li>
                                );
                            })}
                        </ul>
                    )}
                </Card>
                </div>
            </div>

            <ConfirmDialog
                open={dialog === 'suspend'}
                tone="danger"
                icon={Pause}
                size="md"
                title={u.suspendTitle(1)}
                details={[
                    { label: u.detailUsers, value: name },
                    { label: u.detailEffect, value: u.suspendEffect },
                    { label: u.detailLearning, value: u.learningKept },
                ]}
                warning={u.suspendWarning}
                confirmLabel={u.suspendConfirm(1)}
                onCancel={close}
                onConfirm={() => act('suspend')}
            />
            <ConfirmDialog
                open={dialog === 'activate'}
                icon={Play}
                size="md"
                title={u.activateTitle(1)}
                details={[
                    { label: u.detailUsers, value: name },
                    { label: u.detailEffect, value: u.activateEffect },
                ]}
                confirmLabel={u.activateConfirm(1)}
                onCancel={close}
                onConfirm={() => act('activate')}
            />
            <ConfirmDialog
                open={dialog === 'reopen'}
                icon={UserCheck}
                size="md"
                title={u.reopenTitle(name)}
                details={[
                    { label: u.detailUsers, value: `${name} · ${person.email}` },
                    { label: u.detailEffect, value: u.reopenEffect },
                ]}
                confirmLabel={u.reopenConfirm}
                onCancel={close}
                onConfirm={() => act('reopen')}
            />
            <ConfirmDialog
                open={dialog === 'delete'}
                tone="danger"
                size="md"
                title={u.deleteTitle(name)}
                details={[
                    { label: u.detailUsers, value: `${name} · ${person.email}` },
                    { label: u.detailAfter, value: u.deleteEffect },
                    { label: u.detailKeep, value: u.deleteKeep },
                ]}
                warning={u.deleteWarning}
                confirmLabel={u.deleteConfirm}
                onCancel={close}
                onConfirm={() => act('delete')}
            />
            <SetPasswordDialog open={dialog === 'password'} user={person} onClose={close} check={check} />
            <ResetLinkDialog open={dialog === 'reset'} user={person} onClose={close} check={check} />
            {sessionDialog}
        </AdminShell>
    );
}
