/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
// lucide-react ships ESM under the "browser" export condition that jsdom uses by
// default; the CommonJS build is picked here without changing the shared Jest config.
import { render, screen, fireEvent } from '@testing-library/react';
import { Plus } from 'lucide-react';
import Button from './Button';

describe('Button', () => {
    let warnSpy;

    beforeEach(() => {
        warnSpy = jest.spyOn(console, 'warn').mockImplementation(() => {});
    });

    afterEach(() => {
        warnSpy.mockRestore();
    });

    it('calls onClick when enabled', () => {
        const onClick = jest.fn();
        render(<Button onClick={onClick}>บันทึก</Button>);
        fireEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        expect(onClick).toHaveBeenCalledTimes(1);
    });

    it('blocks clicks while loading and stays focusable', () => {
        const onClick = jest.fn();
        render(
            <Button loading onClick={onClick}>
                บันทึก
            </Button>,
        );
        const button = screen.getByRole('button', { name: /บันทึก/ });
        fireEvent.click(button);
        expect(onClick).not.toHaveBeenCalled();
        expect(button).toHaveAttribute('aria-busy', 'true');
        expect(button).toHaveAttribute('aria-disabled', 'true');
        // Not the native disabled attribute, so keyboard focus is not lost mid-action.
        expect(button).not.toBeDisabled();
        button.focus();
        expect(button).toHaveFocus();
    });

    it('blocks clicks when disabled', () => {
        const onClick = jest.fn();
        render(
            <Button disabled onClick={onClick}>
                บันทึก
            </Button>,
        );
        const button = screen.getByRole('button', { name: 'บันทึก' });
        expect(button).toBeDisabled();
        fireEvent.click(button);
        expect(onClick).not.toHaveBeenCalled();
    });

    it('does not submit a form by default', () => {
        render(<Button>บันทึก</Button>);
        expect(screen.getByRole('button')).toHaveAttribute('type', 'button');
    });

    it('warns in development when an icon-only button has no aria-label', () => {
        render(<Button icon={Plus} />);
        expect(warnSpy).toHaveBeenCalledWith(expect.stringContaining('aria-label'));
    });

    it('does not warn when an icon-only button is named', () => {
        render(<Button icon={Plus} aria-label="เพิ่มบทเรียน" />);
        expect(warnSpy).not.toHaveBeenCalled();
        expect(screen.getByRole('button', { name: 'เพิ่มบทเรียน' })).toBeInTheDocument();
    });
});
