'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';

const PREFIX = 'gsu_cooldown_';
const noopSubscribe = () => () => undefined;

function readUntil(key) {
    try {
        const value = Number(window.sessionStorage.getItem(PREFIX + key));
        return Number.isFinite(value) ? value : 0;
    } catch {
        return 0;
    }
}

/** A browser-only value read after hydration (server snapshot = fallback). */
export function useBrowserValue(read, fallback) {
    return useSyncExternalStore(noopSubscribe, read, () => fallback);
}

/**
 * Resend cooldown (B7.5 / B8.3 "ส่งอีกครั้งใน 0:42"). The end time lives in
 * sessionStorage per `key` so a reload does not reset it. Not a security
 * control: the API rate limits on its own; this only stops double sends.
 */
export function useCooldown(key, { now = Date.now } = {}) {
    const stored = useBrowserValue(useCallback(() => readUntil(key), [key]), 0);
    const [started, setStarted] = useState(0);
    const until = Math.max(stored, started);
    const [tick, setTick] = useState(() => now());

    useEffect(() => {
        if (until <= tick) return undefined;
        const id = setInterval(() => setTick(now()), 1000);
        return () => clearInterval(id);
    }, [until, tick, now]);

    const start = useCallback((seconds = 60) => {
        const end = now() + Math.max(1, Number(seconds) || 60) * 1000;
        setStarted(end);
        setTick(now());
        try {
            window.sessionStorage.setItem(PREFIX + key, String(end));
        } catch {
            // storage blocked: the cooldown still runs for this page
        }
    }, [key, now]);

    const remaining = Math.max(0, Math.ceil((until - tick) / 1000));
    return { remaining, active: remaining > 0, start };
}

export default useCooldown;
