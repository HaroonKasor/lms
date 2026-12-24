/**
 * @jest-environment jsdom
 */
import { act, render } from '@testing-library/react';
import { SPLASH_ID, SPLASH_KEY, SPLASH_PENDING_CLASS, shouldShowSplash, splashHeadScript, splashPendingCss, splashScript } from './splashGate';
import SplashSkip from './SplashSkip';
import SplashScreen from './SplashScreen';

function mountSplash() {
    document.body.innerHTML = `<div id="${SPLASH_ID}" hidden></div>`;
    return document.getElementById(SPLASH_ID);
}
const runGate = () => new Function(splashScript)();
const setReducedMotion = (on) => {
    window.matchMedia = jest.fn().mockReturnValue({ matches: on });
};

beforeEach(() => {
    window.sessionStorage.clear();
    setReducedMotion(false);
});

describe('shouldShowSplash', () => {
    test('first visit only, never with reduced motion or for crawlers', () => {
        expect(shouldShowSplash({})).toBe(true);
        expect(shouldShowSplash({ seen: true })).toBe(false);
        expect(shouldShowSplash({ reducedMotion: true })).toBe(false);
        expect(shouldShowSplash({ userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' })).toBe(false);
        expect(shouldShowSplash({ userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome/142' })).toBe(true);
    });
});

describe('inline gate script', () => {
    test('shows the splash on the first load of the session, then never again', () => {
        let el = mountSplash();
        runGate();
        expect(el.hidden).toBe(false);
        expect(window.sessionStorage.getItem(SPLASH_KEY)).toBe('1');

        el = mountSplash(); // a reload in the same session
        runGate();
        expect(el.hidden).toBe(true);
    });

    test('stays hidden with reduced motion (and still marks the session)', () => {
        setReducedMotion(true);
        const el = mountSplash();
        runGate();
        expect(el.hidden).toBe(true);
        expect(window.sessionStorage.getItem(SPLASH_KEY)).toBe('1');
    });

    test('blocked storage means no splash, and no error', () => {
        const spy = jest.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
            throw new Error('blocked');
        });
        try {
            const el = mountSplash();
            expect(() => runGate()).not.toThrow();
            expect(el.hidden).toBe(true);
        } finally {
            spy.mockRestore();
        }
    });

    test('does nothing when the splash element is missing', () => {
        document.body.innerHTML = '';
        expect(() => runGate()).not.toThrow();
        expect(window.sessionStorage.getItem(SPLASH_KEY)).toBeNull();
    });
});

describe('white first paint (head script)', () => {
    const runHead = () => new Function(splashHeadScript)();
    const pending = () => document.documentElement.classList.contains(SPLASH_PENDING_CLASS);
    afterEach(() => document.documentElement.classList.remove(SPLASH_PENDING_CLASS));

    test('marks <html> only when the splash will show, and does not set the session flag', () => {
        runHead();
        expect(pending()).toBe(true);
        expect(window.sessionStorage.getItem(SPLASH_KEY)).toBeNull();
        expect(splashPendingCss).toContain(SPLASH_PENDING_CLASS);
    });

    test('never marks <html> for a returning visitor or with reduced motion', () => {
        window.sessionStorage.setItem(SPLASH_KEY, '1');
        runHead();
        expect(pending()).toBe(false);
        window.sessionStorage.clear();
        setReducedMotion(true);
        runHead();
        expect(pending()).toBe(false);
    });

    test('the body script clears the class when it decides not to show, or on skip', () => {
        jest.useFakeTimers();
        try {
            document.documentElement.classList.add(SPLASH_PENDING_CLASS);
            document.body.innerHTML = '';
            runGate();
            expect(pending()).toBe(false);
            window.sessionStorage.clear();
            document.documentElement.classList.add(SPLASH_PENDING_CLASS);
            const el = mountSplash();
            runGate();
            expect(pending()).toBe(true);
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
            jest.advanceTimersByTime(200);
            expect(el.hidden).toBe(true);
            expect(pending()).toBe(false);
        } finally {
            jest.useRealTimers();
        }
    });

    test('a timeout clears the class even if nothing else does', () => {
        jest.useFakeTimers();
        try {
            document.documentElement.classList.add(SPLASH_PENDING_CLASS);
            mountSplash();
            runGate();
            jest.advanceTimersByTime(2700);
            expect(pending()).toBe(false);
        } finally {
            jest.useRealTimers();
        }
    });
});

describe('skip before hydration', () => {
    test('the inline script alone skips on a key press', () => {
        jest.useFakeTimers();
        try {
            const el = mountSplash();
            runGate();
            expect(el.hidden).toBe(false);
            window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
            expect(el.classList.contains('is-skipping')).toBe(true);
            jest.advanceTimersByTime(200);
            expect(el.hidden).toBe(true);
        } finally {
            jest.useRealTimers();
        }
    });
});

describe('SplashSkip', () => {
    test('a key press or a tap skips; the splash ends hidden without moving focus', () => {
        jest.useFakeTimers();
        try {
            const el = mountSplash();
            el.hidden = false;
            const button = document.createElement('button');
            document.body.appendChild(button);
            button.focus();
            render(<SplashSkip />, { container: document.body.appendChild(document.createElement('div')) });
            act(() => {
                window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
                jest.advanceTimersByTime(200);
            });
            expect(el.hidden).toBe(true);
            expect(document.activeElement).toBe(button);
        } finally {
            jest.useRealTimers();
        }
    });

    test('ends on its own when the CSS sequence finishes', () => {
        const el = mountSplash();
        el.hidden = false;
        render(<SplashSkip />, { container: document.body.appendChild(document.createElement('div')) });
        const end = new Event('animationend', { bubbles: true });
        Object.defineProperty(end, 'animationName', { value: 'gsu-splash-gone' });
        act(() => {
            el.dispatchEvent(end);
        });
        expect(el.hidden).toBe(true);
    });

    test('does nothing when the splash is already hidden (later loads, client navigation)', () => {
        const el = mountSplash();
        const add = jest.spyOn(window, 'addEventListener');
        render(<SplashSkip />, { container: document.body.appendChild(document.createElement('div')) });
        expect(add).not.toHaveBeenCalledWith('keydown', expect.any(Function), true);
        expect(el.hidden).toBe(true);
        add.mockRestore();
    });
});

describe('end state and skip never restart from opacity 1', () => {
    const mockOpacity = (value) => jest.spyOn(window, 'getComputedStyle').mockReturnValue({ opacity: String(value) });
    afterEach(() => jest.restoreAllMocks());

    const scenarios = {
        'inline script': () => {
            const el = mountSplash();
            runGate();
            return { el, listenersGone: () => true };
        },
        SplashSkip: () => {
            const el = mountSplash();
            el.hidden = false;
            render(<SplashSkip />, { container: document.body.appendChild(document.createElement('div')) });
            return { el };
        },
    };

    Object.entries(scenarios).forEach(([name, setup]) => {
        test(`${name}: a skip mid-fade freezes the current opacity and fades from there`, () => {
            jest.useFakeTimers();
            try {
                const { el } = setup();
                mockOpacity(0.4);
                act(() => {
                    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Tab' }));
                });
                expect(el.classList.contains('is-skipping')).toBe(true);
                expect(el.style.opacity).toBe('0'); // target of the fade
                expect(el.hidden).toBe(false);
                act(() => {
                    jest.advanceTimersByTime(200);
                });
                expect(el.hidden).toBe(true);
            } finally {
                jest.useRealTimers();
            }
        });

        test(`${name}: a skip after the sequence ended (opacity 0) ends at once, never flashes white`, () => {
            jest.useFakeTimers();
            try {
                const { el } = setup();
                mockOpacity(0);
                act(() => {
                    window.dispatchEvent(new Event('pointerdown'));
                });
                expect(el.style.opacity).toBe('0');
                expect(el.hidden).toBe(true);
            } finally {
                jest.useRealTimers();
            }
        });

        test(`${name}: after the end animation the listeners are gone, so a late click does nothing`, () => {
            const { el } = setup();
            const end = new Event('animationend', { bubbles: true });
            Object.defineProperty(end, 'animationName', { value: 'gsu-splash-gone' });
            act(() => {
                el.dispatchEvent(end);
            });
            expect(el.hidden).toBe(true);
            el.hidden = false; // simulate the worst case: something un-hides it
            el.classList.remove('is-skipping');
            act(() => {
                window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter' }));
                window.dispatchEvent(new Event('pointerdown'));
            });
            expect(el.classList.contains('is-skipping')).toBe(false);
        });
    });

    test('the CSS ends on opacity alone, then flips visibility in a separate animation', () => {
        const { container } = render(<SplashScreen />);
        const css = container.querySelector('style').textContent;
        const out = css.match(/@keyframes gsu-splash-out \{([^@]*)\}\s*@keyframes/)[1];
        expect(out).toContain('opacity: 0');
        expect(out).not.toContain('visibility');
        expect(css).toMatch(/@keyframes gsu-splash-gone \{ to \{ visibility: hidden; pointer-events: none; \} \}/);
        expect(css).toMatch(/\.gsu-splash\.is-skipping \{ animation: none;/);
        expect(css).not.toContain('gsu-splash-skip');
    });
});
