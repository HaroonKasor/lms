'use client';

import { useState } from 'react';
import Link from 'next/link';
import { CalendarDays, Download, Link2, Linkedin, Mail, MessageCircle, Share2, ShieldCheck } from 'lucide-react';
import { Button, Menu, formatThaiDate, useToast } from '@/components/ui';
import { cx, colorTransition, focusRing } from '@/components/ui/cx';
import { downloadCertificatePdf, shareTargets, verifyUrl } from './certUtils';
import { c } from './strings';

/** Copy text; returns true when it worked. */
export async function copyText(text) {
    try {
        await navigator.clipboard.writeText(text);
        return true;
    } catch {
        return false;
    }
}

function openExternal(url) {
    const tab = window.open(url, '_blank', 'noopener,noreferrer');
    if (tab) tab.opener = null;
}

/**
 * My-certificates card (B3.1 476:15331 / B3.1c 476:15869): drawn preview,
 * title, issued date, verify code, [ดาวน์โหลด PDF] [แชร์ ▾] and
 * "คัดลอกลิงก์ตรวจสอบ". The share menu offers copy, LINE, e-mail and LinkedIn;
 * every link is the public /verify/<code> page.
 */
export default function CertificateTile({ cert, origin }) {
    const toast = useToast();
    const [busy, setBusy] = useState(false);
    const url = verifyUrl(cert.code, origin);
    const targets = shareTargets(url, cert.title);

    const copy = async () => {
        if (await copyText(url)) toast.success(c.linkCopied);
        else toast.error(c.copyFailed);
    };

    const download = async () => {
        setBusy(true);
        const result = await downloadCertificatePdf(cert.code);
        setBusy(false);
        if (result.kind === 'fallback') toast.info(result.message);
        else if (result.kind !== 'downloaded') toast.error(result.message);
    };

    return (
        <article className="flex min-w-0 flex-col gap-3 rounded-control-sm border border-line bg-surface p-4">
            <Link
                href={`/certificates/${encodeURIComponent(cert.code)}`}
                aria-label={c.view(cert.title)}
                className={cx('block overflow-hidden rounded-tag border border-line', colorTransition, focusRing, 'ui-hover:border-brand-line')}
            >
                <MiniCertificate cert={cert} />
            </Link>
            {cert.kind === 'path' ? (
                <span className="inline-flex w-fit rounded-pill bg-brand-soft px-2.5 py-0.5 text-caption font-medium text-brand-strong">{c.pathBadge(cert.courseCount)}</span>
            ) : null}
            <h3 className="m-0 break-words text-body-lg font-semibold text-ink">{cert.title}</h3>
            <dl className="m-0 flex flex-col gap-1.5 text-body-sm text-ink-2">
                <div className="flex items-center gap-2">
                    <CalendarDays aria-hidden="true" size={16} className="shrink-0 text-ink-3" />
                    <dt className="sr-only">{c.issuedOn('')}</dt>
                    <dd className="m-0">{c.issuedOn(formatThaiDate(cert.issuedAt))}</dd>
                </div>
                <div className="flex min-w-0 items-center gap-2">
                    <ShieldCheck aria-hidden="true" size={16} className="shrink-0 text-ink-3" />
                    <dt className="shrink-0">{c.verifyCode}</dt>
                    <dd className="m-0 min-w-0 truncate font-code text-ink" title={cert.code}>
                        {cert.code}
                    </dd>
                </div>
            </dl>
            <div className="mt-1 flex flex-wrap items-center gap-2">
                <Button size="sm" pill leadingIcon={Download} loading={busy} onClick={download}>
                    {c.downloadPdf}
                </Button>
                <Menu
                    label={c.shareMenu(cert.title)}
                    buttonLabel={c.share}
                    icon={Share2}
                    align="start"
                    items={[
                        { label: c.copyLink, icon: Link2, onSelect: copy },
                        { label: c.shareLine, icon: MessageCircle, onSelect: () => openExternal(targets.line) },
                        { label: c.shareEmail, icon: Mail, onSelect: () => window.location.assign(targets.email) },
                        { label: c.shareLinkedIn, icon: Linkedin, onSelect: () => openExternal(targets.linkedin) },
                    ]}
                />
            </div>
            <Button variant="link" leadingIcon={Link2} onClick={copy} className="w-fit">
                {c.copyLink}
            </Button>
        </article>
    );
}

/** Drawn preview (no rendered image exists yet): real name, title, date and code. */
function MiniCertificate({ cert }) {
    return (
        <div aria-hidden="true" className="m-2 flex aspect-[1.414] flex-col items-center justify-center gap-1 rounded-[4px] border border-brand-tint bg-surface p-3 text-center">
            <span className="flex items-center gap-1 text-[10px] font-semibold text-ink">
                <img src="/brand/gsu-mark.svg" alt="" width={12} height={12} />
                GoSkillUp
            </span>
            <span className="text-body font-semibold text-ink sm:text-h4">{c.certificate}</span>
            {cert.recipientName ? (
                <>
                    <span className="text-[9px] leading-3 text-ink-3">{c.givenTo}</span>
                    <span className="line-clamp-1 text-body-sm font-semibold text-brand-strong">{cert.recipientName}</span>
                </>
            ) : null}
            <span className="text-[9px] leading-3 text-ink-3">{c.completedCourse}</span>
            <span className="line-clamp-1 text-caption font-medium text-ink">{cert.title}</span>
            <span className="text-[9px] leading-3 text-ink-3">{formatThaiDate(cert.issuedAt)}</span>
        </div>
    );
}
