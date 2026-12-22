'use client';

import { useEffect, useState } from 'react';
import { CircleCheck, Pause, Play } from 'lucide-react';
import { cx } from '@/components/ui';
import { focusRing } from '@/components/ui/cx';
import CertificateArt from './CertificateArt';
import { s } from './strings';

const INTERVAL_MS = 6000;
const d = s.demo;

function TimeChip({ children }) {
    return <span className="inline-flex items-center gap-1 rounded-pill bg-brand-soft px-2 py-0.5 font-code text-caption font-medium text-brand-strong">▷ {children}</span>;
}

/** Slide 1 card ("เรียนต่อจากที่ค้างไว้"); B7.7 reuses it alone. */
export function ContinueIllustration() {
    return (
        <div aria-hidden="true" className="w-full max-w-[520px] rounded-control border border-line bg-surface p-6 shadow-elev-md">
            <p className="m-0 text-body font-semibold text-ink">{d.continueTitle}</p>
            <div className="mt-4 flex gap-3 border-b border-line-subtle pb-5">
                <img src="/images/auth/continue-cover.jpg" alt="" width={80} height={45} className="h-[45px] w-20 shrink-0 rounded-[4px] object-cover" />
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <span className="text-body font-semibold text-ink">{d.course}</span>
                    <span className="text-body-sm text-ink-2">{d.clip}</span>
                    <span className="flex items-center gap-2.5">
                        <span className="h-2 flex-1 overflow-hidden rounded-pill bg-muted"><span className="block h-full w-[58%] bg-brand" /></span>
                        <span className="text-body-sm font-medium text-ink tabular-nums">{d.percent}</span>
                    </span>
                </div>
            </div>
            <div className="flex flex-col gap-3 border-b border-line-subtle py-5">
                <span className="text-caption text-ink-2">{d.lastAsked}</span>
                <span className="flex items-center justify-between gap-3 text-body text-ink">{d.question}<TimeChip>{d.time}</TimeChip></span>
            </div>
            <div className="flex flex-col gap-3 pt-5">
                <span className="text-caption text-ink-2">{d.certificates}</span>
                <span className="flex items-center justify-between gap-3">
                    <span className="text-body font-semibold text-ink">{d.certCount}</span>
                    <span className="flex gap-3"><CertificateArt width={72} /><CertificateArt width={72} /></span>
                </span>
            </div>
        </div>
    );
}

function AskIllustration() {
    return (
        <div aria-hidden="true" className="w-full max-w-[520px] rounded-control border border-line bg-surface p-6 shadow-elev-md">
            <p className="m-0 flex items-center gap-2 text-body-sm text-ink-2">
                <span className="rounded-pill bg-brand-soft px-2.5 py-0.5 text-caption font-medium text-brand-strong">{d.askAi}</span>
                {d.course}
            </p>
            <p className="m-0 ml-auto mt-4 w-fit rounded-control-sm border border-brand-line bg-brand-soft px-4 py-2.5 text-body text-ink">{d.userQuestion}</p>
            <p className="m-0 mt-5 text-body text-ink">{d.answer}</p>
            <p className="m-0 mt-4 flex flex-wrap items-center gap-2 text-caption text-ink-3">
                {d.reference}
                {d.times.map((t) => <TimeChip key={t}>{t}</TimeChip>)}
            </p>
        </div>
    );
}

function CertificateIllustration() {
    return (
        <div aria-hidden="true" className="w-full max-w-[520px] rounded-control border border-line bg-surface p-3.5 shadow-elev-md">
            <CertificateArt width={492} fluid />
            <span className="mt-3.5 inline-flex items-center gap-2 rounded-pill bg-success-soft px-3 py-1.5 text-body-sm font-medium text-success-ink">
                <CircleCheck size={16} className="text-success" />
                {d.verified}
            </span>
        </div>
    );
}

const ILLUSTRATIONS = [ContinueIllustration, AskIllustration, CertificateIllustration];

function prefersReducedMotion() {
    try {
        return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
        return false;
    }
}

/**
 * B7.1 right panel: three feature slides (Figma 440:13177, 457:14302,
 * 457:14480). Auto-advances every 6 s unless paused, hovered/focused, or the
 * visitor asked for reduced motion (WCAG 2.2.2 pause control included).
 */
export default function LoginCarousel() {
    const [index, setIndex] = useState(0);
    const [paused, setPaused] = useState(false);
    const [holding, setHolding] = useState(false);
    const total = s.slides.length;

    useEffect(() => {
        if (paused || holding || prefersReducedMotion()) return undefined;
        const id = setInterval(() => setIndex((i) => (i + 1) % total), INTERVAL_MS);
        return () => clearInterval(id);
    }, [paused, holding, total]);

    const slide = s.slides[index];
    const Illustration = ILLUSTRATIONS[index];
    return (
        <section
            aria-roledescription="carousel"
            aria-label={s.carouselLabel}
            className="flex h-full flex-col"
            onMouseEnter={() => setHolding(true)}
            onMouseLeave={() => setHolding(false)}
            onFocus={() => setHolding(true)}
            onBlur={() => setHolding(false)}
        >
            <div aria-roledescription="slide" aria-label={s.slideOf(index + 1, total)} aria-live={paused ? 'polite' : 'off'} className="flex flex-1 flex-col">
                <h2 className="m-0 text-[2rem] font-semibold leading-[3rem] text-ink">
                    {slide.title[0]}<br />{slide.title[1]}
                </h2>
                <p className="m-0 mt-5 text-body-lg text-ink-2">{slide.body}</p>
                <div className="mt-14 flex flex-1 items-start">
                    <Illustration />
                </div>
            </div>
            <div className="mt-8 flex items-center justify-between">
                <div className="flex items-center gap-1">
                    {s.slides.map((item, n) => (
                        <button
                            key={item.body}
                            type="button"
                            aria-label={s.slideOf(n + 1, total)}
                            aria-current={n === index ? 'true' : undefined}
                            onClick={() => setIndex(n)}
                            className={cx('relative inline-flex h-6 items-center justify-center rounded-pill px-1', focusRing)}
                        >
                            <span className={cx('block h-2 rounded-pill transition-[width] motion-reduce:transition-none', n === index ? 'w-7 bg-brand-deep' : 'w-2 bg-brand-line')} />
                        </button>
                    ))}
                </div>
                <button
                    type="button"
                    onClick={() => setPaused((p) => !p)}
                    aria-label={paused ? s.play : s.pause}
                    aria-pressed={paused}
                    className={cx('inline-flex size-9 items-center justify-center rounded-pill border border-line-strong bg-surface text-ink-icon ui-hover:bg-hover', focusRing)}
                >
                    {paused ? <Play aria-hidden="true" size={16} /> : <Pause aria-hidden="true" size={16} />}
                </button>
            </div>
        </section>
    );
}
