'use client';

import './globals.css';
import ErrorContent from '@/components/shells/ErrorContent';
import { s } from '@/components/shells/strings';

// B15.2 when the root layout itself fails. It replaces the whole document, so
// it brings its own <html>, <body> and styles, and avoids the shells
// (their providers live in the layout that just failed).
export default function GlobalError({ error, retry, reset }) {
    return (
        <html lang="th">
            <body className="min-h-dvh bg-surface text-ink">
                <title>{`${s.error500Title} · GoSkillUp`}</title>
                <header className="flex h-[68px] items-center gap-2 border-b border-line px-4 sm:px-10">
                    <img src="/brand/gsu-mark.svg" alt="" width={32} height={32} />
                    <span className="text-[20px] font-bold text-ink" style={{ fontFamily: 'var(--font-outfit)' }}>
                        {s.brand}
                    </span>
                </header>
                <main id="main">
                    <ErrorContent error={error} onRetry={() => (retry || reset)?.()} />
                </main>
            </body>
        </html>
    );
}
