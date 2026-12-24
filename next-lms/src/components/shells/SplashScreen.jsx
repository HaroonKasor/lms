import SplashSkip from './SplashSkip';
import { SPLASH_ID, splashScript } from './splashGate';
import { WORDMARK_PATH } from './splashWordmark';
import { s } from './strings';

/**
 * First-visit splash (Figma "หน้าโหลดเปิดเว็บ (แอนิเมชันโลโก้)"):
 *   479:16054 เริ่ม — the ก mark fades in and scales up
 *   479:16060 วาดโลโก้ — the full mark (arch, hook, Up square), centred, 160px
 *   479:16066 ชื่อแบรนด์ — the mark moves left, "GoSkillUp" (Outfit Bold 92) appears
 *   479:16074 เปิดหน้า — the page shows through the fading layer (40%)
 * Figma gives no timing; the sequence runs in 1.5 s:
 *   0.1–0.5 s the ก (hook + arch) fades in while scaling 0.92 → 1 · 0.5–0.7 s the
 *   Up square pops · 0.85–1.1 s lockup slides left and the wordmark appears ·
 *   1.05–1.2 s the lockup fades out on its own · 1.2–1.5 s only the plain white
 *   background fades out. The lockup is already gone before the page shows
 *   through, so it never overlaps page content.
 *
 * Only `opacity` and `transform` animate, on HTML boxes (no stroke drawing), so
 * the compositor runs them and nothing can freeze half-drawn while the page
 * hydrates. The sequence starts at the first frame that paints the overlay,
 * not behind a main-thread gate, so a busy page cannot delay the end.
 *
 * It is an overlay on top of the page, which renders and loads underneath as
 * usual. Rendered `hidden`; the inline script (its first child, so it runs
 * before any page paint) un-hides it only on the first full load of the browser
 * session (see splashGate.js). The <style> comes before the element so the
 * overlay is styled as soon as it is parsed. Pure CSS animation that ends
 * hidden, so it can never stick; SplashSkip handles skip on click / key and the
 * clean-up.
 *
 * End state: `gsu-splash-out` animates opacity only (compositor), so the page
 * is visible on time even while the main thread is busy hydrating. A second,
 * separate `gsu-splash-gone` animation flips visibility / pointer-events right
 * after; if it is late the overlay is already fully transparent.
 */
export default function SplashScreen() {
    return (
        <>
            <style>{`
                .gsu-splash { position: fixed; inset: 0; z-index: 200; display: flex; align-items: center; justify-content: center; background: var(--color-surface, #fff);
                    --s: min(160px, 22vw); animation: gsu-splash-out 1.5s linear forwards, gsu-splash-gone 0.01s 1.5s forwards; }
                .gsu-splash[hidden] { display: none; }
                .gsu-splash.is-skipping { animation: none; transition: opacity 0.15s ease-out; pointer-events: none; }
                .gsu-splash.is-skipping .gsu-splash-lockup { animation: none; opacity: 0; }
                .gsu-splash-lockup { display: flex; align-items: center; gap: calc(var(--s) * 0.15);
                    transform: translateX(calc(var(--s) * 1.369)); animation: gsu-splash-slide 0.25s 0.85s cubic-bezier(0.2, 0, 0, 1) forwards, gsu-splash-lockup-out 0.15s 1.05s ease-in forwards; }
                .gsu-splash-mark { position: relative; width: var(--s); height: var(--s); flex: none; opacity: 0; transform: scale(0.92); animation: gsu-splash-appear 0.4s 0.1s ease-out both; }
                .gsu-splash-mark svg { position: absolute; inset: 0; width: 100%; height: 100%; overflow: visible; }
                .gsu-splash-word { width: calc(var(--s) * 2.5875); height: calc(var(--s) * 0.5375); flex: none; overflow: visible; opacity: 0; transform: translateX(-12px); animation: gsu-splash-word 0.25s 0.85s ease-out forwards; }
                .gsu-splash-dot { transform-origin: 86.46% 15.63%; transform: scale(0); animation: gsu-splash-pop 0.2s 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) both; }
                @keyframes gsu-splash-appear { from { opacity: 0; transform: scale(0.92); } to { opacity: 1; transform: scale(1); } }
                @keyframes gsu-splash-pop { to { transform: scale(1); } }
                @keyframes gsu-splash-slide { to { transform: translateX(0); } }
                @keyframes gsu-splash-word { to { opacity: 1; transform: translateX(0); } }
                @keyframes gsu-splash-lockup-out { to { opacity: 0; } }
                @keyframes gsu-splash-out { 0%, 80% { opacity: 1; } 100% { opacity: 0; } }
                @keyframes gsu-splash-gone { to { visibility: hidden; pointer-events: none; } }
                @media (prefers-reduced-motion: reduce) { .gsu-splash { display: none; } }
            `}</style>
            <div id={SPLASH_ID} hidden role="status" aria-label={s.loading} className="gsu-splash" suppressHydrationWarning>
                {/* First child on purpose: it runs as soon as the overlay's start tag is parsed, before the (large) wordmark path, so no frame of the page is painted first. */}
                <script dangerouslySetInnerHTML={{ __html: splashScript }} />
                <div className="gsu-splash-lockup">
                    <div className="gsu-splash-mark" aria-hidden="true">
                        <svg viewBox="0 0 32 32" fill="none">
                            <path
                                d="M10.6667 15.6667C8.66667 12.6667 6 13.3333 6 15.6667C6 17.3333 7.33333 18.3333 8.66667 18"
                                strokeWidth="3"
                                strokeLinecap="round"
                                stroke="var(--color-brand)"
                            />
                            <path
                                d="M10.6667 26.6667V14.6667C10.6667 9.66667 13.2 6.33333 17.3333 6.33333C21.4667 6.33333 23.6667 9.66667 23.6667 14.6667V26.6667"
                                strokeWidth="4.33333"
                                strokeLinecap="round"
                                strokeLinejoin="round"
                                stroke="var(--color-brand)"
                            />
                        </svg>
                        <svg viewBox="0 0 32 32" fill="none" className="gsu-splash-dot">
                            <rect x="25.3333" y="2.66667" width="4.66667" height="4.66667" rx="1.33333" fill="var(--color-brand)" />
                        </svg>
                    </div>
                    {/* Outlined path, not text: a text wordmark would become the page's LCP element. */}
                    <svg aria-hidden="true" viewBox="0 0 414 86" className="gsu-splash-word">
                        <path d={WORDMARK_PATH} fill="var(--color-ink, #0b0e14)" />
                    </svg>
                </div>
            </div>
            <SplashSkip />
        </>
    );
}
