'use client';

import Link from 'next/link';
import { CalendarDays, Download, Link2, Share2, ShieldCheck } from 'lucide-react';
import Button, { buttonClasses } from './Button';
import Cover from './Cover';
import { useToast } from './Toast';
import { cx, colorTransition, focusRing } from './cx';
import { formatThaiDate } from './format';
import { t } from './strings';

/**
 * My certificates card (Figma B3.1 476:15331): certificate preview, title,
 * issued date (พ.ศ.), verification code in mono, then
 * [ดาวน์โหลด PDF] [แชร์] and a "คัดลอกลิงก์ตรวจสอบ" link.
 * The preview opens the certificate (view).
 *
 * certificate: { code, title, recipientName?, issuedAt (ISO),
 *                previewUrl?, viewHref, pdfHref, verifyUrl }
 */
export default function CertificateCard({ certificate, className }) {
    const toast = useToast();
    const c = certificate;

    const copy = async () => {
        try {
            await navigator.clipboard.writeText(c.verifyUrl);
            toast.success(t.linkCopied);
        } catch {
            toast.error(t.copyFailed);
        }
    };

    const share = async () => {
        if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
            try {
                await navigator.share({ title: c.title, url: c.verifyUrl });
                return;
            } catch (error) {
                if (error?.name === 'AbortError') return; // closed by the user
            }
        }
        copy();
    };

    return (
        <article className={cx('flex min-w-0 flex-col gap-3 rounded-control-sm border border-line bg-surface p-4', className)}>
            <Link
                href={c.viewHref}
                aria-label={t.viewCertificate(c.title)}
                className={cx('block overflow-hidden rounded-control-sm border border-line', colorTransition, focusRing, 'ui-hover:border-brand-line')}
            >
                {c.previewUrl ? (
                    <Cover src={c.previewUrl} sizes="(max-width: 640px) 100vw, 320px" className="aspect-[1.414] w-full" />
                ) : (
                    <MiniCertificate certificate={c} />
                )}
            </Link>
            <h3 className="m-0 text-body-lg font-semibold text-ink">{c.title}</h3>
            <dl className="m-0 flex flex-col gap-1.5 text-body-sm text-ink-2">
                <div className="flex items-center gap-2">
                    <dt className="sr-only">{t.issuedOn('')}</dt>
                    <CalendarDays aria-hidden="true" size={16} className="shrink-0 text-ink-3" />
                    <dd className="m-0">{t.issuedOn(formatThaiDate(c.issuedAt))}</dd>
                </div>
                <div className="flex items-center gap-2">
                    <ShieldCheck aria-hidden="true" size={16} className="shrink-0 text-ink-3" />
                    <dt>{t.verifyCode}</dt>
                    <dd className="m-0 font-code text-ink">{c.code}</dd>
                </div>
            </dl>
            <div className="mt-1 flex flex-wrap items-center gap-2">
                <a href={c.pdfHref} download className={buttonClasses({ variant: 'primary', size: 'sm', pill: true })}>
                    <Download aria-hidden="true" size={16} />
                    {t.downloadPdf}
                </a>
                <Button variant="secondary" size="sm" pill leadingIcon={Share2} onClick={share}>
                    {t.share}
                </Button>
            </div>
            <Button variant="link" leadingIcon={Link2} onClick={copy} className="w-fit">
                {t.copyVerifyLink}
            </Button>
        </article>
    );
}

/**
 * Drawn certificate preview (Figma Learner/Certificate 200:2536, A4
 * landscape): mark + GoSkillUp, heading, recipient, course, issue date,
 * code, inside a thin brand frame. Decorative (aria-hidden): the link or
 * text around it carries the name.
 *
 * `compact` is the dashboard thumbnail (B2.1 470:14368, ~186px wide).
 * certificate: { title, issuedAt, code?, recipientName? }
 */
export function MiniCertificate({ certificate: c, compact = false, className }) {
    const small = 'text-[7px] leading-[10px] text-ink-2';
    return (
        <div aria-hidden="true" className={cx('aspect-[1.414] w-full bg-surface', compact ? 'p-1' : 'p-2', className)}>
            <div
                className={cx(
                    'flex h-full flex-col items-center justify-center overflow-hidden rounded-[2px] border border-brand-tint text-center',
                    compact ? 'gap-0.5 px-2 py-1.5' : 'gap-1 px-4 py-3',
                )}
            >
                <span className={cx('inline-flex items-center gap-1 font-semibold text-ink', compact ? 'text-[8px] leading-[10px]' : 'text-caption')}>
                    <img src="/brand/gsu-mark.svg" alt="" width={compact ? 10 : 14} height={compact ? 10 : 14} />
                    GoSkillUp
                </span>
                <span className={cx('font-semibold text-ink', compact ? 'text-[11px] leading-4' : 'text-body')}>{t.certificate}</span>
                {c.recipientName ? (
                    <>
                        <span className={compact ? small : 'text-[10px] leading-3 text-ink-3'}>{t.certificateFor}</span>
                        <span className={cx('max-w-full truncate font-semibold text-brand-strong', compact ? 'text-[9px] leading-3' : 'text-body-sm')}>{c.recipientName}</span>
                    </>
                ) : null}
                <span className={compact ? small : 'text-[10px] leading-3 text-ink-3'}>{t.completedCourse}</span>
                <span className={cx('line-clamp-1 max-w-full font-medium text-ink', compact ? 'text-[8px] leading-[11px]' : 'text-caption')}>{c.title}</span>
                {c.issuedAt ? (
                    <span className={compact ? small : 'text-[10px] leading-3 text-ink-3'}>
                        {compact ? t.issuedOn(formatThaiDate(c.issuedAt)) : formatThaiDate(c.issuedAt)}
                    </span>
                ) : null}
                {c.code && !compact ? <span className="mt-1 font-code text-[10px] leading-3 text-ink-3">{c.code}</span> : null}
            </div>
        </div>
    );
}
