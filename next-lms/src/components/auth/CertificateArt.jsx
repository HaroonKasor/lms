'use client';

import { useEffect, useRef, useState } from 'react';
import { s } from './strings';

const W = 760;
const H = 537;
const d = s.demo;

/**
 * Figma "Learner/Certificate" (200:2536), drawn at its real 760 × 537 size and
 * scaled to `width` (Figma: "scale the instance for thumbnails"), so a 72px
 * thumb is the same picture as the 480px card. `fluid` fills the parent width
 * (measured, so it shrinks with the panel). Decorative: the slide text
 * says what it shows. Assets are the Figma exports in /brand/certificate-preview.
 */
export default function CertificateArt({ width = W, fluid = false, className }) {
    const ref = useRef(null);
    const [measured, setMeasured] = useState(null);
    useEffect(() => {
        if (!fluid || !ref.current || typeof ResizeObserver === 'undefined') return undefined;
        const box = ref.current;
        const observer = new ResizeObserver(() => setMeasured(box.clientWidth));
        observer.observe(box);
        return () => observer.disconnect();
    }, [fluid]);
    const actual = fluid ? measured || width : width;
    const scale = actual / W;
    return (
        <div ref={ref} aria-hidden="true" className={className} style={{ width: fluid ? '100%' : width, maxWidth: fluid ? width : undefined, height: Math.round(H * scale), position: 'relative', overflow: 'hidden' }}>
            <div className="absolute left-0 top-0 origin-top-left border border-line bg-surface font-brand" style={{ width: W, height: H, transform: `scale(${scale})` }}>
                <div className="absolute left-[15px] top-[15px] flex h-[505px] w-[728px] flex-col items-center overflow-hidden rounded-[4px] border border-brand-line px-12 pb-7 pt-9">
                    <div className="flex items-center gap-[9px]">
                        <img src="/brand/certificate-preview/logo-mark.svg" alt="" width={32} height={32} />
                        <div className="flex flex-col whitespace-nowrap">
                            <span className="text-[20px] font-bold leading-[23px] text-[#1b2027]" style={{ fontFamily: 'var(--font-outfit)' }}>
                                GoSkillUp
                            </span>
                            <span className="text-[8px] font-medium leading-3 text-[#1c78e2]">{d.tagline}</span>
                        </div>
                    </div>
                    <p className="m-0 mt-5 whitespace-nowrap text-[40px] font-semibold leading-[60px] text-ink">{d.certificate}</p>
                    <p className="m-0 mt-2 whitespace-nowrap text-[16px] leading-[26px] text-ink-2">{d.certFor}</p>
                    <p className="m-0 mt-2 whitespace-nowrap text-[32px] font-semibold leading-[48px] text-brand-strong">{d.recipient}</p>
                    <p className="m-0 mt-2 whitespace-nowrap text-[16px] leading-[26px] text-ink-2">{d.completed}</p>
                    <p className="m-0 whitespace-nowrap text-[22px] font-semibold leading-[26px] text-ink">{d.course}</p>
                    <p className="m-0 mt-1.5 whitespace-nowrap text-[16px] leading-[26px] text-ink-2">{d.certMeta}</p>
                    <div className="flex-1" />
                    <div className="flex w-full items-end gap-6">
                        <div className="flex flex-col gap-1 whitespace-nowrap">
                            <span className="text-[16px] font-semibold leading-[26px] text-ink">{d.signer}</span>
                            <span className="h-px w-[180px] bg-line-strong" />
                            <span className="text-[12px] leading-[18px] text-ink-2">{d.signerTitle}</span>
                        </div>
                        <div className="flex-1" />
                        <div className="relative size-24 shrink-0 overflow-hidden">
                            <img src="/brand/certificate-preview/seal-ring.svg" alt="" width={96} height={96} className="absolute left-0 top-0" />
                            <img src="/brand/certificate-preview/seal-fill.png" alt="" width={84} height={84} className="absolute left-1.5 top-1.5" />
                            <img src="/brand/certificate-preview/seal-mark.svg" alt="" width={30} height={30} className="absolute left-[33px] top-[19.5px]" />
                            <span className="absolute left-6 top-[55.5px] whitespace-nowrap text-[9px] font-medium leading-3 text-[#1466d2]">{d.sealVerified}</span>
                            <span className="absolute left-[21.38px] top-[69px] whitespace-nowrap text-[6.75px] font-medium leading-[9px] text-[#525c69]" style={{ fontFamily: 'var(--font-outfit)' }}>
                                {d.certNumber}
                            </span>
                        </div>
                        <div className="flex-1" />
                        <div className="flex flex-col items-center gap-1.5">
                            <img src="/brand/certificate-preview/qr.svg" alt="" width={83} height={83} />
                            <span className="whitespace-nowrap font-code text-[12px] font-medium leading-[18px] text-ink-2">{d.certNumber}</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
}
