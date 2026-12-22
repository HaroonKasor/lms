/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { splitMatches } from './highlight';
import { searchUrl } from './searchConfig';
import { contactHrefFor } from './strings';

const replace = jest.fn();
const push = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ replace, push, refresh: jest.fn(), prefetch: jest.fn() }) }));

// HelpViews imports the server data module; the tests only render pure parts.
jest.mock('./helpData', () => ({ articleHref: (c, a) => `/help/${c}?article=${a}#${a}`, getCategories: jest.fn(), getPopularWithCategory: jest.fn(), searchHelp: jest.fn() }));
jest.mock('@/components/landing/SectionError', () => () => null);

import HelpSearchField from './HelpSearchField';
import { Highlighted } from './HelpParts';
import { AnswerList } from './HelpViews';

beforeEach(() => {
    replace.mockReset();
    push.mockReset();
});

describe('highlight', () => {
    it('splits every case-insensitive match', () => {
        expect(splitMatches('Excel and EXCEL', 'excel')).toEqual([
            { text: 'Excel', match: true },
            { text: ' and ', match: false },
            { text: 'EXCEL', match: true },
        ]);
        expect(splitMatches('ใบประกาศออกให้ ใบประกาศ', 'ใบประกาศ').filter((p) => p.match)).toHaveLength(2);
        expect(splitMatches('abc', '')).toEqual([{ text: 'abc', match: false }]);
        expect(splitMatches(null, 'x')).toEqual([{ text: '', match: false }]);
    });

    it('renders snippets as text: markup in the data or the query is never parsed', () => {
        const evil = '<img src=x onerror="window.__pwned=1"> ใบประกาศ <script>window.__pwned=2</script>';
        const { container } = render(
            <p>
                <Highlighted text={evil} query="ใบประกาศ" />
            </p>,
        );
        expect(container.querySelector('img')).toBeNull();
        expect(container.querySelector('script')).toBeNull();
        expect(container.textContent).toBe(evil);
        expect(container.querySelector('mark')).toHaveTextContent('ใบประกาศ');
        const { container: c2 } = render(<Highlighted text="a <b>b</b> c" query="<b>" />);
        expect(c2.querySelector('b')).toBeNull();
        expect(c2.querySelector('mark')).toHaveTextContent('<b>');
    });

    it('builds search URLs and contact topics', () => {
        expect(searchUrl(' ลืมรหัส ')).toBe(`/help?q=${encodeURIComponent('ลืมรหัส')}`);
        expect(searchUrl('')).toBe('/help');
        expect(searchUrl('x'.repeat(150))).toBe(`/help?q=${'x'.repeat(100)}`);
        expect(contactHrefFor('certificates')).toBe('/contact?topic=certificate');
        expect(contactHrefFor('technical')).toBe('/contact?topic=technical');
        expect(contactHrefFor('learning')).toBe('/contact');
    });
});

describe('HelpSearchField', () => {
    it('live: debounces typing into one /help?q= navigation and skips 1-letter queries', async () => {
        jest.useFakeTimers();
        const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
        render(<HelpSearchField live />);
        await user.type(screen.getByRole('searchbox', { name: 'ค้นหาคำถาม' }), 'ก');
        act(() => jest.advanceTimersByTime(500));
        expect(replace).not.toHaveBeenCalled();
        await user.type(screen.getByRole('searchbox'), 'ารเรียน');
        act(() => jest.advanceTimersByTime(500));
        expect(replace).toHaveBeenCalledTimes(1);
        expect(replace).toHaveBeenCalledWith(`/help?q=${encodeURIComponent('การเรียน')}`, { scroll: false });
        jest.useRealTimers();
    });

    it('submit mode: Enter goes to the results page; clear empties the box', async () => {
        const user = userEvent.setup();
        render(<HelpSearchField initialQuery="" />);
        const box = screen.getByRole('searchbox');
        await user.type(box, 'ใบประกาศ{Enter}');
        expect(push).toHaveBeenCalledWith(`/help?q=${encodeURIComponent('ใบประกาศ')}`);
        await user.click(screen.getByRole('button', { name: 'ล้างคำค้น' }));
        expect(box).toHaveValue('');
    });
});

describe('AnswerList (B13.2)', () => {
    const articles = [
        { slug: 'a', title: 'คำถาม A', body: 'คำตอบ **A**' },
        { slug: 'b', title: 'คำถาม B', body: '<script>alert(1)</script> ตอบ B' },
    ];

    it('opens the first answer by default, or the ?article= one', () => {
        const { container, rerender } = render(<AnswerList articles={articles} openSlug={null} contactHref="/contact" />);
        expect(container.querySelector('#a')).toHaveAttribute('open');
        expect(container.querySelector('#b')).not.toHaveAttribute('open');
        rerender(<AnswerList articles={articles} openSlug="b" contactHref="/contact" />);
        expect(container.querySelector('#b')).toHaveAttribute('open');
        expect(container.querySelector('script')).toBeNull();
    });

    it('empty category shows the empty state', () => {
        render(<AnswerList articles={[]} openSlug={null} contactHref="/contact" />);
        expect(screen.getByText('หมวดนี้ยังไม่มีคำถาม')).toBeInTheDocument();
    });
});
