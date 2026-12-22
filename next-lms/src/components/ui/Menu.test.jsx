/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Menu from './Menu';
import Pagination, { pageItems } from './Pagination';

function setup(overrides = {}) {
    const handlers = { edit: jest.fn(), view: jest.fn(), archive: jest.fn(), remove: jest.fn() };
    const items = [
        { label: 'แก้ไขคอร์ส', onSelect: handlers.edit },
        { label: 'ดูหน้าคอร์ส', onSelect: handlers.view },
        { label: 'เก็บถาวร', onSelect: handlers.archive, disabled: true, reason: 'มีผู้เรียนอยู่' },
        { type: 'separator' },
        { label: 'ลบคอร์ส', tone: 'danger', onSelect: handlers.remove },
    ];
    render(<Menu label="ตัวเลือกของ SAF-001" items={items} {...overrides} />);
    return { handlers, trigger: screen.getByRole('button', { name: 'ตัวเลือกของ SAF-001' }) };
}

describe('Menu', () => {
    it('opens from the keyboard and moves with arrows, Home and End', async () => {
        const user = userEvent.setup();
        const { trigger } = setup();
        expect(trigger).toHaveAttribute('aria-haspopup', 'menu');
        trigger.focus();
        await user.keyboard('{ArrowDown}');
        expect(trigger).toHaveAttribute('aria-expanded', 'true');
        expect(screen.getByRole('menu')).toBeInTheDocument();
        expect(screen.getByRole('menuitem', { name: 'แก้ไขคอร์ส' })).toHaveFocus();

        await user.keyboard('{ArrowDown}');
        expect(screen.getByRole('menuitem', { name: 'ดูหน้าคอร์ส' })).toHaveFocus();
        await user.keyboard('{ArrowUp}{ArrowUp}');
        // wraps to the last item (the separator is skipped)
        expect(screen.getByRole('menuitem', { name: 'ลบคอร์ส' })).toHaveFocus();
        await user.keyboard('{Home}');
        expect(screen.getByRole('menuitem', { name: 'แก้ไขคอร์ส' })).toHaveFocus();
        await user.keyboard('{End}');
        expect(screen.getByRole('menuitem', { name: 'ลบคอร์ส' })).toHaveFocus();
    });

    it('opens on the last item with ArrowUp', async () => {
        const user = userEvent.setup();
        const { trigger } = setup();
        trigger.focus();
        await user.keyboard('{ArrowUp}');
        expect(screen.getByRole('menuitem', { name: 'ลบคอร์ส' })).toHaveFocus();
    });

    it('jumps by typed letter', async () => {
        const user = userEvent.setup();
        const { trigger } = setup();
        trigger.focus();
        await user.keyboard('{Enter}');
        await user.keyboard('ล');
        expect(screen.getByRole('menuitem', { name: 'ลบคอร์ส' })).toHaveFocus();
    });

    it('runs an item with Enter, closes and returns focus to the button', async () => {
        const user = userEvent.setup();
        const { trigger, handlers } = setup();
        trigger.focus();
        await user.keyboard('{Enter}{ArrowDown}{Enter}');
        expect(handlers.view).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
        expect(trigger).toHaveFocus();
    });

    it('does not run a disabled item and closes on Escape', async () => {
        const user = userEvent.setup();
        const { trigger, handlers } = setup();
        await user.click(trigger);
        const disabled = screen.getByRole('menuitem', { name: /เก็บถาวร/ });
        expect(disabled).toHaveAttribute('aria-disabled', 'true');
        await user.click(disabled);
        expect(handlers.archive).not.toHaveBeenCalled();
        await user.keyboard('{Escape}');
        expect(screen.queryByRole('menu')).not.toBeInTheDocument();
        expect(trigger).toHaveFocus();
    });
});

describe('Pagination', () => {
    it('lists pages with gaps', () => {
        expect(pageItems(1, 5)).toEqual([1, 2, 3, 4, 5]);
        expect(pageItems(1, 20)).toEqual([1, 2, 3, 4, 5, 'gap-end', 20]);
        expect(pageItems(10, 20)).toEqual([1, 'gap-start', 9, 10, 11, 'gap-end', 20]);
        expect(pageItems(20, 20)).toEqual([1, 'gap-start', 16, 17, 18, 19, 20]);
    });

    it('marks the current page and moves with previous / next', async () => {
        const user = userEvent.setup();
        const onPageChange = jest.fn();
        render(<Pagination page={1} pageSize={8} total={24} onPageChange={onPageChange} unit="คอร์ส" />);
        expect(screen.getByText('1–8 จาก 24 คอร์ส')).toBeInTheDocument();
        expect(screen.getByText('หน้า 1 จาก 3')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'ไปหน้า 1' })).toHaveAttribute('aria-current', 'page');
        expect(screen.getByRole('button', { name: 'หน้าก่อนหน้า' })).toBeDisabled();
        await user.click(screen.getByRole('button', { name: 'หน้าถัดไป' }));
        expect(onPageChange).toHaveBeenCalledWith(2);
    });
});
