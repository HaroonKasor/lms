'use client';

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react';
import { ChevronRight, Lock } from 'lucide-react';
import { Modal, Switch, buttonClasses, cx, useToast } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import CookieBar from './CookieBar';
import {
    CONSENT_UPDATED_EVENT,
    COOKIE_SETTINGS_EVENT,
    LEGACY_COOKIE_SETTINGS_EVENT,
    buildConsent,
    getConsentId,
    readConsent,
    syncConsent,
    writeConsent,
} from './cookieConsentStore';
import { cookieStrings as c } from './cookieStrings';

const CATEGORIES = ['necessary', 'analytics', 'marketing'];

function subscribeToConsent(onChange) {
    window.addEventListener(CONSENT_UPDATED_EVENT, onChange);
    window.addEventListener('storage', onChange);
    return () => {
        window.removeEventListener(CONSENT_UPDATED_EVENT, onChange);
        window.removeEventListener('storage', onChange);
    };
}

const getServerSnapshot = () => null;

/**
 * Site-wide cookie consent (Figma B12.1 bar, B12.2 settings, B12.3 saved
 * toast, B12.4 closed, B12.5 footer link). Mounted once in app/layout.js,
 * replacing the legacy English CookieConsentBanner.
 *
 * - The bar shows until a choice exists for the current policy version.
 *   It is a plain fixed region: no backdrop, no focus trap, page stays usable.
 * - "ปฏิเสธที่ไม่จำเป็น" and "ยอมรับทั้งหมด" share variant and width.
 * - The dialog (shared Modal) traps focus; it opens from the bar or from
 *   the `gsu:cookie-settings` / `open-cookie-settings` window events.
 *
 * `policyVersion` comes from the server (resolveCookiePolicyVersion), so a
 * COOKIE_POLICY_VERSION bump re-prompts everyone.
 */
export default function CookieConsent({ policyVersion }) {
    const toast = useToast();
    const [dialogOpen, setDialogOpen] = useState(false);
    const [draft, setDraft] = useState({ analytics: false, marketing: false });
    const [saving, setSaving] = useState(false);

    // The saved choice lives in a cookie/localStorage (an external store):
    // null on the server and during hydration, so the bar never flashes for
    // people who already chose; re-read after every save and on other tabs' saves.
    const getSnapshot = useCallback(() => JSON.stringify(readConsent(policyVersion)), [policyVersion]);
    const snapshot = useSyncExternalStore(subscribeToConsent, getSnapshot, getServerSnapshot);
    const ready = snapshot !== null;
    const consent = ready ? JSON.parse(snapshot) : null;

    useEffect(() => {
        const open = () => {
            const saved = readConsent(policyVersion);
            setDraft({ analytics: Boolean(saved?.categories.analytics), marketing: Boolean(saved?.categories.marketing) });
            setDialogOpen(true);
        };
        window.addEventListener(COOKIE_SETTINGS_EVENT, open);
        window.addEventListener(LEGACY_COOKIE_SETTINGS_EVENT, open);
        return () => {
            window.removeEventListener(COOKIE_SETTINGS_EVENT, open);
            window.removeEventListener(LEGACY_COOKIE_SETTINGS_EVENT, open);
        };
    }, [policyVersion]);

    const apply = (choice, source) => {
        if (saving) return;
        setSaving(true);
        const payload = buildConsent({ ...choice, source }, { policyVersion, consentId: getConsentId() });
        writeConsent(payload);
        window.dispatchEvent(new CustomEvent(CONSENT_UPDATED_EVENT, { detail: payload }));
        setDialogOpen(false);
        setSaving(false);
        toast.success(c.saved);
        syncConsent(payload);
    };

    const openFromBar = () => {
        setDraft({ analytics: false, marketing: false });
        setDialogOpen(true);
    };

    return (
        <>
            {ready && !consent && !dialogOpen ? (
                <CookieBar
                    onSettings={openFromBar}
                    onReject={() => apply({ analytics: false, marketing: false }, 'banner_reject')}
                    onAccept={() => apply({ analytics: true, marketing: true }, 'banner_accept_all')}
                />
            ) : null}
            <Modal
                open={dialogOpen}
                onClose={() => setDialogOpen(false)}
                title={c.title}
                size="md"
                footer={
                    <div className="flex w-full flex-col-reverse gap-3 sm:flex-row sm:[&>*]:flex-1">
                        <button type="button" onClick={() => apply(draft, 'settings_save')} className={buttonClasses({ variant: 'primary', size: 'lg', pill: true })}>
                            {c.save}
                        </button>
                        <button type="button" onClick={() => apply({ analytics: true, marketing: true }, 'settings_accept_all')} className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>
                            {c.acceptAll}
                        </button>
                        <button type="button" onClick={() => apply({ analytics: false, marketing: false }, 'settings_reject')} className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>
                            {c.reject}
                        </button>
                    </div>
                }
            >
                <ul className="m-0 flex list-none flex-col gap-4 p-0">
                    {CATEGORIES.map((key) => (
                        <CategoryCard
                            key={key}
                            id={key}
                            locked={key === 'necessary'}
                            checked={key === 'necessary' ? true : draft[key]}
                            onChange={(value) => setDraft((prev) => ({ ...prev, [key]: value }))}
                        />
                    ))}
                </ul>
            </Modal>
        </>
    );
}

function CategoryCard({ id, locked, checked, onChange }) {
    const [expanded, setExpanded] = useState(id === 'analytics');
    const text = c.categories[id];
    const detailId = `cookie-${id}-detail`;
    return (
        <li className="flex flex-col gap-2 rounded-control-sm border border-line px-5 py-4">
            <div className="flex items-center gap-3">
                <button
                    type="button"
                    aria-expanded={expanded}
                    aria-controls={detailId}
                    onClick={() => setExpanded((v) => !v)}
                    className={cx('-ml-1 inline-flex min-h-11 min-w-0 flex-1 cursor-pointer items-center gap-3 rounded-tag text-left text-body-lg font-medium text-ink sm:min-h-8', colorTransition, focusRing)}
                >
                    <ChevronRight aria-hidden="true" size={18} className={cx('shrink-0 text-ink-icon transition-transform motion-reduce:transition-none', expanded && 'rotate-90')} />
                    {text.name}
                </button>
                {locked ? (
                    <span className="inline-flex shrink-0 items-center gap-1.5 rounded-pill bg-muted px-2.5 py-1 text-caption font-medium text-ink-2">
                        <Lock aria-hidden="true" size={14} />
                        {c.alwaysOn}
                    </span>
                ) : (
                    <Switch checked={checked} onCheckedChange={onChange} aria-label={text.name} />
                )}
            </div>
            <p className="m-0 text-body text-ink-2">{text.summary}</p>
            {expanded ? (
                <p id={detailId} className="m-0 pl-7 text-body text-ink-2">
                    {text.detail}
                </p>
            ) : (
                <span id={detailId} hidden />
            )}
        </li>
    );
}
