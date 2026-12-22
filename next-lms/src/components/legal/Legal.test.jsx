/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, render, screen, within } from '@testing-library/react';
import { activeSection } from './scrollSpy';
import { privacy, terms } from './content';
import LegalToc from './LegalToc';

describe('scroll-spy', () => {
    const sections = [
        { id: 'a', top: 300 },
        { id: 'b', top: 900 },
        { id: 'c', top: 1500 },
    ];
    it('picks the last section whose top passed the offset line', () => {
        expect(activeSection(sections, 120)).toBe('a'); // before the first one: still the first
        expect(activeSection([{ id: 'a', top: -400 }, { id: 'b', top: 100 }, { id: 'c', top: 700 }], 120)).toBe('b');
        expect(activeSection([{ id: 'a', top: -900 }, { id: 'b', top: -300 }, { id: 'c', top: 121 }], 120)).toBe('c');
        expect(activeSection([{ id: 'a', top: -900 }, { id: 'b', top: -300 }, { id: 'c', top: 600 }], 120, true)).toBe('c'); // page bottom
        expect(activeSection([], 120)).toBeNull();
    });
});

describe('legal content', () => {
    it('privacy and terms each have 10 numbered sections with unique ids', () => {
        for (const doc of [privacy, terms]) {
            expect(doc.sections).toHaveLength(10);
            expect(new Set(doc.sections.map((s) => s.id)).size).toBe(10);
        }
        // The cookie link in the bar points at this anchor.
        expect(privacy.sections.some((s) => s.id === 'cookies')).toBe(true);
    });
});

describe('LegalToc', () => {
    it('marks the section in view as the current location', () => {
        document.body.innerHTML = '';
        const ids = ['one', 'two'];
        const tops = { one: -500, two: 80 };
        ids.forEach((id) => {
            const el = document.createElement('section');
            el.id = id;
            el.getBoundingClientRect = () => ({ top: tops[id] });
            document.body.appendChild(el);
        });
        render(<LegalToc sections={[{ id: 'one', title: 'หนึ่ง' }, { id: 'two', title: 'สอง' }]} related={{ href: '/terms', label: 'ข้อตกลง →' }} />);
        act(() => {
            window.dispatchEvent(new Event('scroll'));
        });
        const navs = screen.getAllByRole('navigation', { name: 'ในหน้านี้' });
        const current = within(navs[navs.length - 1]).getByRole('link', { name: '2. สอง' });
        expect(current).toHaveAttribute('aria-current', 'location');
        expect(within(navs[navs.length - 1]).getByRole('link', { name: '1. หนึ่ง' })).not.toHaveAttribute('aria-current');
    });
});
