'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Search, X } from 'lucide-react';
import { buttonClasses, cx, useToast } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { MAX_CODE, normaliseCode } from './verifyResult';
import { verifyStrings as s } from './strings';

/**
 * Verify form (B5.6/B5.7): opens /verify/<code>. Without JavaScript it
 * submits GET /verify?code=, which redirects to the same page.
 */
export default function VerifyForm({ initialCode = '' }) {
    const router = useRouter();
    const toast = useToast();
    const [code, setCode] = useState(initialCode);

    const onSubmit = (event) => {
        event.preventDefault();
        const value = normaliseCode(code);
        if (!value) {
            toast.error(s.required);
            return;
        }
        router.push(`/verify/${encodeURIComponent(value)}`);
    };

    return (
        <form action="/verify" method="get" onSubmit={onSubmit} className="flex w-full flex-col gap-3 sm:flex-row sm:items-center">
            <div className={cx('flex h-11 min-w-0 shrink-0 items-center gap-2.5 rounded-pill border border-line-input bg-surface px-4 sm:flex-1', colorTransition, 'focus-within:border-2 focus-within:border-brand focus-within:px-[15px]')}>
                <Search aria-hidden="true" size={18} className="shrink-0 text-ink-icon" />
                <label htmlFor="verify-code" className="sr-only">
                    {s.inputLabel}
                </label>
                <input
                    id="verify-code"
                    name="code"
                    value={code}
                    onChange={(event) => setCode(event.target.value)}
                    maxLength={MAX_CODE}
                    placeholder={s.placeholder}
                    autoComplete="off"
                    spellCheck={false}
                    className="min-w-0 flex-1 bg-transparent text-body text-ink outline-none placeholder:text-ink-3"
                />
                {code ? (
                    <button type="button" onClick={() => setCode('')} aria-label={s.clear} className={cx('-mr-1 inline-flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-pill text-ink-3 ui-hover:bg-hover ui-hover:text-ink', colorTransition, focusRing)}>
                        <X aria-hidden="true" size={16} />
                    </button>
                ) : null}
            </div>
            <button type="submit" className={buttonClasses({ variant: 'primary', size: 'lg', pill: true })}>
                {s.submit}
            </button>
        </form>
    );
}
