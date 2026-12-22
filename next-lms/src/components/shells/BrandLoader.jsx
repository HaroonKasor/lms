import { cx } from '@/components/ui';
import { s } from './strings';

/**
 * Branded load screen (Figma 479:16054 … 479:16074): the GoSkillUp mark draws
 * itself stroke by stroke, then the square dot appears; it loops while
 * loading. With prefers-reduced-motion the finished mark is shown, still.
 *
 * Deliberately NOT wired into src/app/loading.js: that file wraps every old
 * page too, and a full-screen splash there would delay first paint on
 * navigation. Use it for a new segment's loading.js or a client-side wait
 * of more than ~400ms.
 *
 * The paths are the GSU/Mark asset from Figma (also /brand/gsu-mark.svg).
 */
export default function BrandLoader({ fullScreen = true, label = s.loading, className }) {
    return (
        <div
            role="status"
            aria-live="polite"
            className={cx('flex items-center justify-center bg-surface', fullScreen ? 'fixed inset-0 z-[100]' : 'py-16', className)}
        >
            <svg aria-hidden="true" width="56" height="56" viewBox="0 0 32 32" fill="none" className="gsu-loader">
                <path
                    pathLength="1"
                    className="gsu-loader-arch"
                    d="M10.6667 26.6667V14.6667C10.6667 9.66667 13.2 6.33333 17.3333 6.33333C21.4667 6.33333 23.6667 9.66667 23.6667 14.6667V26.6667"
                    strokeWidth="4.33333"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                    stroke="var(--color-brand)"
                />
                <path
                    pathLength="1"
                    className="gsu-loader-hook"
                    d="M10.6667 15.6667C8.66667 12.6667 6 13.3333 6 15.6667C6 17.3333 7.33333 18.3333 8.66667 18"
                    strokeWidth="3"
                    strokeLinecap="round"
                    stroke="var(--color-brand)"
                />
                <rect className="gsu-loader-dot" x="25.3333" y="2.66667" width="4.66667" height="4.66667" rx="1.33333" fill="var(--color-brand)" />
            </svg>
            <span className="sr-only">{label}</span>
            <style>{`
                .gsu-loader-arch, .gsu-loader-hook { stroke-dasharray: 1; stroke-dashoffset: 1; }
                .gsu-loader-arch { animation: gsu-draw 1.6s ease-in-out infinite; }
                .gsu-loader-hook { animation: gsu-draw-hook 1.6s ease-in-out infinite; }
                .gsu-loader-dot { transform-box: fill-box; transform-origin: center; animation: gsu-dot 1.6s ease-in-out infinite; }
                @keyframes gsu-draw { 0% { stroke-dashoffset: 1; } 45%, 85% { stroke-dashoffset: 0; } 100% { stroke-dashoffset: -1; } }
                @keyframes gsu-draw-hook { 0%, 30% { stroke-dashoffset: 1; } 55%, 85% { stroke-dashoffset: 0; } 100% { stroke-dashoffset: -1; } }
                @keyframes gsu-dot { 0%, 50% { transform: scale(0); } 65%, 85% { transform: scale(1); } 100% { transform: scale(0); } }
                @media (prefers-reduced-motion: reduce) {
                    .gsu-loader-arch, .gsu-loader-hook { animation: none; stroke-dashoffset: 0; }
                    .gsu-loader-dot { animation: none; transform: none; }
                }
            `}</style>
        </div>
    );
}
