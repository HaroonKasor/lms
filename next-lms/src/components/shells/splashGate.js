// First-visit splash gate (Figma "หน้าโหลดเปิดเว็บ", 479:16054 … 479:16074).
//
// The same rules run twice: as `shouldShowSplash` (unit-tested) and as the
// inline script below, which runs while the HTML is parsed, right after the
// hidden splash element, so the first paint already has the right state
// (Next.js "Preventing flash before hydration" pattern). With no JS the splash
// stays `hidden`; the page is never covered.

export const SPLASH_KEY = 'gsu.splash.seen';
export const SPLASH_ID = 'gsu-splash';
/** Longest the splash may stay up, from the moment it was un-hidden (ms). */
export const SPLASH_MAX_MS = 1500;
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview/i;

/** Show once per browser session, never with reduced motion or to crawlers. */
export function shouldShowSplash({ seen = false, reducedMotion = false, userAgent = '' } = {}) {
    if (seen || reducedMotion) return false;
    return !BOT.test(String(userAgent));
}

/**
 * Runs before paint. The flag is set first, so a reload during the animation
 * (or any later full load in this session) never plays it again. Every
 * browser API is inside try/catch: blocked storage means no splash. Skip on
 * click / tap / key is wired here too, so it works before React hydrates.
 */
export const splashScript = `(function(){try{var el=document.getElementById(${JSON.stringify(SPLASH_ID)});if(!el)return;var k=${JSON.stringify(SPLASH_KEY)};var seen=!!window.sessionStorage.getItem(k);window.sessionStorage.setItem(k,"1");var rm=!!(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches);if(seen||rm)return;if(${BOT.toString()}.test(navigator.userAgent||""))return;el.setAttribute("data-start",String(Math.round(performance.now())));el.removeAttribute("hidden");var w=window,sk=function(){w.removeEventListener("pointerdown",sk,true);w.removeEventListener("keydown",sk,true);el.classList.add("is-skipping");w.setTimeout(function(){el.hidden=true;},160);};w.addEventListener("pointerdown",sk,true);w.addEventListener("keydown",sk,true);}catch(e){}})();`;
