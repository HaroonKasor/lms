'use client';

import { useEffect, useState } from 'react';
import { ErrorState, Skeleton, Switch, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/client/apiFetch';
import { Card } from './ProfileFrame';
import { PREF_KEYS } from './rules';
import { p } from './strings';

/**
 * B9.5 อีเมลแจ้งเตือน: three switches that save at once
 * (PUT /api/me/notification-prefs with all three). A failed save puts the
 * switch back and says why.
 */
export default function NotificationsSection() {
    const toast = useToast();
    const [state, setState] = useState({ status: 'loading', prefs: null, error: null });
    const [attempt, setAttempt] = useState(0);
    const [saving, setSaving] = useState(null);

    useEffect(() => {
        let alive = true;
        apiFetch('/api/me/notification-prefs').then((result) => {
            if (!alive) return;
            if (result.ok && result.data?.prefs) setState({ status: 'ready', prefs: result.data.prefs, error: null });
            else setState({ status: 'error', prefs: null, error: result.error?.message || null });
        });
        return () => {
            alive = false;
        };
    }, [attempt]);

    const toggle = async (key, on) => {
        if (saving) return;
        const before = state.prefs;
        const next = Object.fromEntries(PREF_KEYS.map((name) => [name, name === key ? on : Boolean(before[name])]));
        setState((prev) => ({ ...prev, prefs: next }));
        setSaving(key);
        const result = await apiFetch('/api/me/notification-prefs', { method: 'PUT', body: next });
        setSaving(null);
        if (!result.ok) {
            setState((prev) => ({ ...prev, prefs: before }));
            toast.error(result.status === 429 ? p.rateLimited : result.error?.message || p.failed);
            return;
        }
        if (result.data?.prefs) setState((prev) => ({ ...prev, prefs: result.data.prefs }));
        const what = p.prefs[key].toast;
        toast.success(on ? p.prefOn(what) : p.prefOff(what));
    };

    let body;
    if (state.status === 'loading') {
        body = (
            <div role="status" aria-busy="true" aria-label={p.loading} className="flex flex-col">
                {PREF_KEYS.map((key) => (
                    <div key={key} className="flex items-center justify-between border-b border-line-subtle py-4">
                        <Skeleton width={180} height={14} />
                        <Skeleton width={36} height={20} rounded="rounded-pill" />
                    </div>
                ))}
            </div>
        );
    } else if (state.status === 'error') {
        body = (
            <ErrorState
                title={p.loadError}
                message={state.error}
                retryLabel={p.retry}
                onRetry={() => {
                    setState({ status: 'loading', prefs: null, error: null });
                    setAttempt((n) => n + 1);
                }}
                className="px-0 py-0"
            />
        );
    } else {
        body = (
            <ul className="m-0 flex list-none flex-col p-0">
                {PREF_KEYS.map((key) => (
                    <li key={key} className="flex items-center justify-between gap-4 border-b border-line-subtle py-4">
                        <span id={`pref-${key}`} className="text-body font-medium text-ink">{p.prefs[key].label}</span>
                        <Switch
                            checked={Boolean(state.prefs[key])}
                            onCheckedChange={(on) => toggle(key, on)}
                            disabled={saving !== null}
                            aria-labelledby={`pref-${key}`}
                        />
                    </li>
                ))}
            </ul>
        );
    }

    return (
        <Card title={p.notificationsTitle} titleId="notifications-title">
            {body}
        </Card>
    );
}
