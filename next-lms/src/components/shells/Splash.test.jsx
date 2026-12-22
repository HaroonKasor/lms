/**
 * @jest-environment jsdom
 */
import { act, render } from '@testing-library/react';
import { SPLASH_ID, SPLASH_KEY, shouldShowSplash, splashScript } from './splashGate';
import SplashSkip from './SplashSkip';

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
        Object.defineProperty(end, 'animationName', { value: 'gsu-splash-out' });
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
