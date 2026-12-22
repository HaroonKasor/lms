/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Select, { listPlacement } from './Select';

const OPTIONS = Array.from({ length: 6 }, (_, i) => ({ value: String(i), label: `ตัวเลือก ${i}` }));
const rootAt = (top, height = 40) => ({ getBoundingClientRect: () => ({ top, bottom: top + height, left: 0, right: 300, width: 300, height }) });

describe('Select placement', () => {
    test('opens below when there is room, above when there is not, and clamps when neither side fits', () => {
        expect(listPlacement(rootAt(100), 6, 900)).toEqual({ side: 'down', maxHeight: null });
        expect(listPlacement(rootAt(780), 6, 900)).toEqual({ side: 'up', maxHeight: null });
        expect(listPlacement(rootAt(300), 20, 400)).toEqual({ side: 'up', maxHeight: null });
        expect(listPlacement(rootAt(150), 20, 400)).toEqual({ side: 'down', maxHeight: 202 });
        expect(listPlacement(rootAt(230), 20, 400)).toEqual({ side: 'up', maxHeight: 222 });
        expect(listPlacement(null, 6, 900)).toEqual({ side: 'down', maxHeight: null });
    });

    test('near the bottom of the viewport the list renders above the trigger and stays usable', async () => {
        const realHeight = window.innerHeight;
        window.innerHeight = 900;
        const spy = jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(() => ({ top: 820, bottom: 860, left: 0, right: 300, width: 300, height: 40, x: 0, y: 820, toJSON() {} }));
        const onChange = jest.fn();
        render(<Select aria-label="หมวดหมู่" options={OPTIONS} value="" onChange={onChange} />);
        await userEvent.click(screen.getByRole('combobox', { name: 'หมวดหมู่' }));
        const list = screen.getByRole('listbox');
        expect(list).toHaveAttribute('data-placement', 'up');
        expect(list.className).toContain('bottom-full');
        await userEvent.click(screen.getByRole('option', { name: 'ตัวเลือก 5' }));
        expect(onChange).toHaveBeenCalledWith('5', OPTIONS[5]);
        spy.mockRestore();
        window.innerHeight = realHeight;
    });
});
