'use client';

import { usePathname } from 'next/navigation';

// Plain <style> (React 19 hoists and dedupes it by href). The old styled-jsx
// block added a jsx-* class only on the client — the App Router has no
// styled-jsx registry here — so every page hydrated with a className mismatch.
const KEYFRAMES = '@keyframes page-fade-in{from{opacity:0}to{opacity:1}}';

export default function PageTransition({ children }) {
    const pathname = usePathname();

    return (
        <>
            <style href="gsu-page-fade-in" precedence="default">
                {KEYFRAMES}
            </style>
            <div key={pathname} className="motion-reduce:transition-none" style={{ animation: 'page-fade-in 500ms ease-out' }}>
                {children}
            </div>
        </>
    );
}
