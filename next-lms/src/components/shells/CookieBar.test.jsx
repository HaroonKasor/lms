/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render } from '@testing-library/react';
import CookieBar from './CookieBar';

jest.mock('next/link', () => ({ __esModule: true, default: ({ children, href }) => <a href={href}>{children}</a> }));

const root = document.documentElement;
let observe;
let callback;

beforeEach(() => {
    observe = jest.fn();
    callback = null;
    global.ResizeObserver = class {
        constructor(cb) {
            callback = cb;
        }
        observe(node) {
            observe(node);
        }
        disconnect() {}
    };
    // jsdom has no layout: fake a visible bar at 800 of a 908px viewport.
    window.innerHeight = 908;
    Element.prototype.getClientRects = function getClientRects() {
        return this.style.display === 'none' ? [] : [{}];
    };
    Element.prototype.getBoundingClientRect = function getBoundingClientRect() {
        return { top: 800, bottom: 892, height: 92, width: 300, left: 0, right: 300, x: 0, y: 800 };
    };
});

const space = () => root.style.getPropertyValue('--cookie-bar-space');

test('a visible bar reserves the room from its top edge to the viewport bottom', () => {
    render(<CookieBar />);
    expect(space()).toBe('116px');
    expect(root.hasAttribute('data-cookie-bar')).toBe(true);
});

test('a bar that is present but display:none reserves nothing', () => {
    const { container } = render(<CookieBar className="hidden" />);
    const bar = container.querySelector('section');
    bar.style.display = 'none';
    act(() => callback());
    expect(space()).toBe('0px');
    expect(root.hasAttribute('data-cookie-bar')).toBe(false);
});

test('it follows the bar when it becomes visible again, and cleans up on unmount', () => {
    const { container, unmount } = render(<CookieBar />);
    const bar = container.querySelector('section');
    bar.style.display = 'none';
    act(() => callback());
    expect(space()).toBe('0px');
    bar.style.display = '';
    act(() => callback());
    expect(space()).toBe('116px');
    unmount();
    expect(space()).toBe('');
    expect(root.hasAttribute('data-cookie-bar')).toBe(false);
});
