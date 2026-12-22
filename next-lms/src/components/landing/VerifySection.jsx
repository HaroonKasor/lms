'use client';

import { useState } from 'react';
import Image from 'next/image';
import { useRouter } from 'next/navigation';
import { Award } from 'lucide-react';
import { buttonClasses, cx, useToast } from '@/components/ui';
import { colorTransition } from '@/components/ui/cx';
import { CONTAINER } from './parts';
import { landingStrings } from './strings';

const v = landingStrings.verify;
const MAX_CODE = 64;

/** Trim and cap a certificate number; the verify page validates it again. */
export function normaliseCode(value) {
    return String(value || '').trim().slice(0, MAX_CODE);
}

/**
 * 9 · ตรวจสอบใบประกาศ (420:12973). The form opens /verify/<code> (phase 1f
 * page, public). Without JavaScript it still submits GET /verify?code=.
 * An empty box is reported in a toast, not an inline line (ui rules §6).
 */
export default function VerifySection() {
    const router = useRouter();
    const toast = useToast();
    const [code, setCode] = useState('');

    const onSubmit = (event) => {
        event.preventDefault();
        const value = normaliseCode(code);
        if (!value) {
            toast.error(v.required);
            return;
        }
        router.push(`/verify/${encodeURIComponent(value)}`);
    };

    return (
        <section aria-labelledby="landing-verify" className="overflow-hidden bg-brand-soft">
            <div className={cx(CONTAINER, 'flex flex-col items-center gap-10 py-16 lg:flex-row lg:gap-16 lg:py-[72px]')}>
                <div className="flex w-full min-w-0 flex-col gap-5 lg:max-w-[536px]">
                    <h2 id="landing-verify" className="m-0 text-h2 text-ink sm:text-h1">
                        {v.title}
                    </h2>
                    <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                        {v.points.map((point) => (
                            <li key={point} className="flex items-center gap-3 text-body text-ink">
                                <span aria-hidden="true" className="size-1.5 shrink-0 rounded-pill bg-brand" />
                                {point}
                            </li>
                        ))}
                    </ul>
                    <form action="/verify" method="get" onSubmit={onSubmit} className="flex w-full flex-col gap-3 sm:flex-row sm:items-center">
                        <div
                            className={cx(
                                // sm:flex-1 only: in the stacked phone layout flex-1 would zero the height.
                                'flex h-12 min-w-0 shrink-0 items-center gap-2.5 rounded-pill border-[1.5px] border-line-input bg-surface px-5 sm:flex-1',
                                colorTransition,
                                'focus-within:border-brand focus-within:shadow-focus',
                            )}
                        >
                            <Award aria-hidden="true" size={20} className="shrink-0 text-ink-icon" />
                            <label htmlFor="landing-verify-code" className="sr-only">
                                {v.inputLabel}
                            </label>
                            <input
                                id="landing-verify-code"
                                name="code"
                                value={code}
                                onChange={(event) => setCode(event.target.value)}
                                maxLength={MAX_CODE}
                                placeholder={v.placeholder}
                                autoComplete="off"
                                spellCheck={false}
                                className="min-w-0 flex-1 bg-transparent text-body text-ink outline-none placeholder:text-ink-3"
                            />
                        </div>
                        <button type="submit" className={buttonClasses({ variant: 'primary', size: 'lg', pill: true })}>
                            {v.submit}
                        </button>
                    </form>
                </div>
                <div className="flex w-full min-w-0 flex-1 justify-center lg:justify-end">
                    {/* Decorative specimen, not a real certificate. */}
                    <Image
                        src="/landing/certificate-3d.png"
                        alt=""
                        width={600}
                        height={430}
                        sizes="(max-width: 1024px) 90vw, 600px"
                        className="h-auto w-full max-w-[600px]"
                    />
                </div>
            </div>
        </section>
    );
}
