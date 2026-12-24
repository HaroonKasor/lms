// First-visit splash gate (Figma "หน้าโหลดเปิดเว็บ", 479:16054 … 479:16074).
//
// The same rules run twice: as `shouldShowSplash` (unit-tested) and as the
// inline script below, which runs while the HTML is parsed, right after the
// hidden splash element, so the first paint already has the right state
// (Next.js "Preventing flash before hydration" pattern). With no JS the splash
// stays `hidden`; the page is never covered.

export const SPLASH_KEY = 'gsu.splash.seen';
export const SPLASH_ID = 'gsu-splash';
/**
 * Last-resort timer (ms, from the inline script). The CSS alone ends the splash
 * (opacity 1 → 0 on the compositor, then `gsu-splash-gone`); this only fires if
 * the sequence never ran or never ended, and then fades out from the CURRENT
 * opacity.
 */
export const SPLASH_MAX_MS = 2500;
/** Last animation of the overlay: its end means the splash is over. */
export const SPLASH_END_ANIMATION = 'gsu-splash-gone';
const BOT = /bot|crawl|spider|slurp|facebookexternalhit|embedly|preview/i;

/** Show once per browser session, never with reduced motion or to crawlers. */
export function shouldShowSplash({ seen = false, reducedMotion = false, userAgent = '' } = {}) {
    if (seen || reducedMotion) return false;
    return !BOT.test(String(userAgent));
}

export const SPLASH_PENDING_CLASS = 'gsu-splash-pending';

// The one place the gate rule lives for the inline scripts (the same rule as
// `shouldShowSplash` above): seen this session, reduced motion, or a crawler.
const GATE = `var k=${JSON.stringify(SPLASH_KEY)};var seen=!!window.sessionStorage.getItem(k);var rm=!!(window.matchMedia&&window.matchMedia("(prefers-reduced-motion: reduce)").matches);var no=seen||rm||${BOT.toString()}.test(navigator.userAgent||"");`;

/**
 * Runs in <head>, before the first paint. Only when the splash WILL show, it
 * marks <html> so the page paints white from the first frame (the body has a
 * light gradient that would otherwise flash before the overlay). It reads the
 * session flag but never sets it. Returning visitors, reduced motion and
 * crawlers get no class, so they never see white.
 */
export const splashHeadScript = `(function(){try{${GATE}if(!no)document.documentElement.classList.add(${JSON.stringify(SPLASH_PENDING_CLASS)});}catch(e){}})();`;

/** Static CSS for the class above; removed again once the lockup has faded out. */
export const splashPendingCss = `html.${SPLASH_PENDING_CLASS},html.${SPLASH_PENDING_CLASS} body{background:#fff}`;

/**
 * Runs before paint. The flag is set first, so a reload during the animation
 * (or any later full load in this session) never plays it again. Every
 * browser API is inside try/catch: blocked storage means no splash. Skip on
 * click / tap / key is wired here too, so it works before React hydrates.
 *
 * End state: `fin` hides the overlay and removes the listeners; it runs when
 * the CSS end animation finishes, or after a skip fade. `sk` (skip) never
 * restarts from opacity 1: it freezes the CURRENT opacity inline, drops the
 * CSS animation and transitions from there to 0 (already 0 → straight to
 * `fin`). Once the splash is over the listeners are gone, so a later click
 * can never bring it back. The white `html` class from the head script is
 * cleared when the lockup has faded out (the overlay is still opaque white
 * then), and in `fin`.
 */
export const splashScript = `(function(){var h=document.documentElement,pc=${JSON.stringify(SPLASH_PENDING_CLASS)},clr=function(){h.classList.remove(pc);};try{var el=document.getElementById(${JSON.stringify(SPLASH_ID)});if(!el){clr();return;}${GATE}window.sessionStorage.setItem(k,"1");if(no){clr();return;}el.setAttribute("data-start",String(Math.round(performance.now())));el.removeAttribute("hidden");var w=window,dn=0,fin,sk;fin=function(){if(dn)return;dn=1;w.removeEventListener("pointerdown",sk,true);w.removeEventListener("keydown",sk,true);el.hidden=true;clr();};sk=function(){if(dn)return;w.removeEventListener("pointerdown",sk,true);w.removeEventListener("keydown",sk,true);var o=parseFloat(w.getComputedStyle(el).opacity);if(!(o>=0))o=1;el.classList.add("is-skipping");el.style.opacity=String(o);if(o<=0.01){fin();return;}void el.offsetWidth;el.style.opacity="0";w.setTimeout(fin,160);};w.addEventListener("pointerdown",sk,true);w.addEventListener("keydown",sk,true);el.addEventListener("animationend",function(e){if(e.target!==el&&e.animationName==="gsu-splash-lockup-out")clr();if(e.target===el&&e.animationName===${JSON.stringify(SPLASH_END_ANIMATION)})fin();});w.setTimeout(sk,${SPLASH_MAX_MS});}catch(e){clr();}})();`;
