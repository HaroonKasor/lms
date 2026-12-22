'use client';

import { useState } from 'react';
import { Bot, CircleCheck, CircleX, Database, FileText, HardDrive, Mail, RotateCw } from 'lucide-react';
import AdminShell from '@/components/shells/AdminShell';
import { Button, ErrorState, Skeleton, StatusPill } from '@/components/ui';
import { useSessionGuard } from '@/components/admin/permissions/SessionExpired';
import { getHealth } from './api';
import { dateTime, useServerData } from './parts';
import { r } from './strings';

const SERVICES = [
    { key: 'database', icon: Database },
    { key: 'mail', icon: Mail },
    { key: 'ai', icon: Bot },
    { key: 'chromium', icon: FileText },
    { key: 'storage', icon: HardDrive },
];

/**
 * G1 การเชื่อมต่อ (Figma 335:27105), states G5. GET /api/admin/health
 * returns only true / false per service (never config, keys or paths), so
 * each card shows connected / not connected and when it was checked. The
 * settings forms (G2–G4: SMTP, keys) need write APIs that do not exist yet
 * (reported).
 */
export default function Connections({ user }) {
    const session = useSessionGuard();
    const { check } = session;
    const [round, setRound] = useState(0);
    const health = useServerData(() => getHealth().then((res) => (res.ok ? { ...res, data: { ...res.data, at: new Date().toISOString() } } : res)), { key: String(round), check });
    const checks = health.data?.checks || {};

    return (
        <AdminShell
            user={user}
            title={r.connTitle}
            actions={
                <Button variant="secondary" leadingIcon={RotateCw} loading={health.status === 'loading'} onClick={() => setRound((n) => n + 1)}>
                    {health.status === 'loading' ? r.checking : r.testAll}
                </Button>
            }
        >
            {health.status === 'error' ? (
                <div className="rounded-card border border-line bg-surface">
                    <ErrorState title={r.connLoadError} message={health.error} onRetry={() => setRound((n) => n + 1)} retryLabel={r.retry} />
                </div>
            ) : (
                <ul aria-label={r.connTitle} className="m-0 grid list-none grid-cols-1 gap-4 p-0 lg:grid-cols-2">
                    {SERVICES.map(({ key, icon: Icon }) => {
                        const ok = checks[key] === true;
                        return (
                            <li key={key} className="flex flex-col gap-4 rounded-card border border-line bg-surface p-5 shadow-elev-xs">
                                <div className="flex items-center gap-3">
                                    <span aria-hidden="true" className="inline-flex size-10 shrink-0 items-center justify-center rounded-control-sm bg-brand-soft text-brand">
                                        <Icon size={20} />
                                    </span>
                                    <h2 className="m-0 min-w-0 flex-1 text-body-lg font-semibold text-ink">{r.connections[key]}</h2>
                                    {health.status === 'loading' ? (
                                        <Skeleton width={96} height={24} className="rounded-pill" />
                                    ) : (
                                        <StatusPill tone={ok ? 'success' : 'danger'} icon={ok ? CircleCheck : CircleX}>
                                            {ok ? r.connected : r.notConnected}
                                        </StatusPill>
                                    )}
                                </div>
                                <dl className="m-0 grid grid-cols-[minmax(auto,7rem)_minmax(0,1fr)] gap-3 text-body">
                                    <dt className="text-body-sm text-ink-2">{r.checkedAt}</dt>
                                    <dd className="m-0 text-ink tabular-nums">{health.status === 'ready' ? dateTime(health.data.at, { seconds: true }) : r.never}</dd>
                                </dl>
                            </li>
                        );
                    })}
                </ul>
            )}
            {session.dialog}
        </AdminShell>
    );
}
