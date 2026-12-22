/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
// lucide-react ships ESM under the "browser" export condition that jsdom uses by
// default; the CommonJS build is picked here without changing the shared Jest config.
import { render, screen, fireEvent } from '@testing-library/react';
import Switch from './Switch';
import Checkbox from './Checkbox';
import Field from './Field';

describe('Switch', () => {
    it('toggles with Space from the keyboard', () => {
        const onCheckedChange = jest.fn();
        render(<Switch label="เปิดสาธารณะ" onCheckedChange={onCheckedChange} />);
        const control = screen.getByRole('switch', { name: 'เปิดสาธารณะ' });
        control.focus();
        expect(control).toHaveFocus();
        expect(control).toHaveAttribute('aria-checked', 'false');

        fireEvent.keyDown(control, { key: ' ', code: 'Space' });
        fireEvent.keyUp(control, { key: ' ', code: 'Space' });
        expect(control).toHaveAttribute('aria-checked', 'true');
        expect(onCheckedChange).toHaveBeenLastCalledWith(true);

        fireEvent.keyDown(control, { key: ' ', code: 'Space' });
        fireEvent.keyUp(control, { key: ' ', code: 'Space' });
        expect(control).toHaveAttribute('aria-checked', 'false');
        expect(onCheckedChange).toHaveBeenLastCalledWith(false);
    });

    it('prevents page scroll on Space keydown', () => {
        render(<Switch label="เปิดสาธารณะ" />);
        const control = screen.getByRole('switch');
        const notCancelled = fireEvent.keyDown(control, { key: ' ', code: 'Space' });
        expect(notCancelled).toBe(false);
    });

    it('toggles through the native click (Enter / mouse / label)', () => {
        render(<Switch label="เปิดสาธารณะ" />);
        const control = screen.getByRole('switch');
        fireEvent.click(screen.getByText('เปิดสาธารณะ'));
        expect(control).toHaveAttribute('aria-checked', 'true');
    });

    it('ignores input when disabled', () => {
        const onCheckedChange = jest.fn();
        render(<Switch label="เปิดสาธารณะ" disabled onCheckedChange={onCheckedChange} />);
        const control = screen.getByRole('switch');
        fireEvent.keyUp(control, { key: ' ', code: 'Space' });
        fireEvent.click(control);
        expect(control).toHaveAttribute('aria-checked', 'false');
        expect(onCheckedChange).not.toHaveBeenCalled();
    });
});

describe('Checkbox', () => {
    it('is a native, focusable checkbox so Space toggles it in the browser', () => {
        render(<Checkbox label="ไม่จำกัดเวลา" />);
        const box = screen.getByRole('checkbox', { name: 'ไม่จำกัดเวลา' });
        expect(box.tagName).toBe('INPUT');
        expect(box).toHaveAttribute('type', 'checkbox');
        expect(box).not.toHaveAttribute('tabindex', '-1');
        box.focus();
        expect(box).toHaveFocus();
        // jsdom does not run the browser's Space activation; it is the same
        // click activation a real keyboard press triggers.
        fireEvent.click(box);
        expect(box).toBeChecked();
    });

    it('toggles when the label text is clicked', () => {
        render(<Checkbox label="ไม่จำกัดเวลา" />);
        fireEvent.click(screen.getByText('ไม่จำกัดเวลา'));
        expect(screen.getByRole('checkbox')).toBeChecked();
    });

    it('exposes the partial state through the indeterminate property', () => {
        render(<Checkbox label="เลือกทั้งหมด" indeterminate />);
        expect(screen.getByRole('checkbox').indeterminate).toBe(true);
    });

    it('links the field error when placed inside a Field', () => {
        render(
            <Field error="ต้องยอมรับเงื่อนไข">
                <Checkbox label="ยอมรับเงื่อนไข" />
            </Field>,
        );
        const box = screen.getByRole('checkbox');
        expect(box).toHaveAttribute('aria-invalid', 'true');
        expect(box).toHaveAccessibleDescription('ต้องยอมรับเงื่อนไข');
    });
});
