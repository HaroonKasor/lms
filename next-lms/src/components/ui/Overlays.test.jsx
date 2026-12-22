/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { useState } from 'react';
import { render, screen, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import Modal from './Modal';
import ConfirmDialog from './ConfirmDialog';
import Drawer from './Drawer';
import { ToastProvider, useToast } from './Toast';

function ModalHarness({ onClose }) {
    const [open, setOpen] = useState(false);
    return (
        <>
            <button type="button" onClick={() => setOpen(true)}>
                เปิดหน้าต่าง
            </button>
            <button type="button">ปุ่มนอกหน้าต่าง</button>
            <Modal
                open={open}
                title="ย้ายคอร์ส"
                onClose={() => {
                    onClose?.();
                    setOpen(false);
                }}
                footer={
                    <>
                        <button type="button">ยกเลิก</button>
                        <button type="button">ย้าย 2 คอร์ส</button>
                    </>
                }
            >
                <input aria-label="ปลายทาง" />
            </Modal>
        </>
    );
}

describe('Modal', () => {
    it('is a labelled modal dialog that traps Tab, closes on Esc and returns focus', async () => {
        const user = userEvent.setup();
        const onClose = jest.fn();
        render(<ModalHarness onClose={onClose} />);
        const opener = screen.getByRole('button', { name: 'เปิดหน้าต่าง' });
        await user.click(opener);

        const dialog = screen.getByRole('dialog', { name: 'ย้ายคอร์ส' });
        expect(dialog).toHaveAttribute('aria-modal', 'true');
        // Focus moved inside (first focusable is the close button).
        expect(dialog).toContainElement(document.activeElement);
        expect(document.documentElement.style.overflow).toBe('hidden');

        const close = screen.getByRole('button', { name: 'ปิด' });
        const last = screen.getByRole('button', { name: 'ย้าย 2 คอร์ส' });
        expect(close).toHaveFocus();
        await user.tab(); // input
        await user.tab(); // ยกเลิก
        await user.tab(); // ย้าย 2 คอร์ส
        expect(last).toHaveFocus();
        await user.tab(); // wraps to the first
        expect(close).toHaveFocus();
        await user.tab({ shift: true }); // wraps back to the last
        expect(last).toHaveFocus();
        expect(screen.getByRole('button', { name: 'ปุ่มนอกหน้าต่าง' })).not.toHaveFocus();

        await user.keyboard('{Escape}');
        expect(onClose).toHaveBeenCalledTimes(1);
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(opener).toHaveFocus();
        expect(document.documentElement.style.overflow).toBe('');
    });
});

describe('Drawer', () => {
    it('traps focus and closes on Esc', async () => {
        const user = userEvent.setup();
        function Harness() {
            const [open, setOpen] = useState(false);
            return (
                <>
                    <button type="button" onClick={() => setOpen(true)}>
                        ดูรายละเอียด
                    </button>
                    <Drawer open={open} title="รายละเอียดผู้เรียน" onClose={() => setOpen(false)}>
                        <a href="#x">ประวัติ</a>
                    </Drawer>
                </>
            );
        }
        render(<Harness />);
        const opener = screen.getByRole('button', { name: 'ดูรายละเอียด' });
        await user.click(opener);
        expect(screen.getByRole('dialog', { name: 'รายละเอียดผู้เรียน' })).toBeInTheDocument();
        await user.tab();
        await user.tab();
        expect(screen.getByRole('dialog')).toContainElement(document.activeElement);
        await user.keyboard('{Escape}');
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        expect(opener).toHaveFocus();
    });
});

describe('ConfirmDialog', () => {
    it('keeps confirm disabled until the exact text is typed', async () => {
        const user = userEvent.setup();
        const onConfirm = jest.fn();
        render(
            <ConfirmDialog
                open
                tone="danger"
                title="ลบถาวร 3 ผู้ใช้"
                details={[{ label: 'ผู้ใช้', value: '3 คน' }]}
                warning="ลบแล้วกู้คืนไม่ได้"
                confirmText="ลบถาวร"
                confirmLabel="ลบถาวร 3 ผู้ใช้"
                onConfirm={onConfirm}
                onCancel={() => {}}
            />,
        );
        const confirm = screen.getByRole('button', { name: 'ลบถาวร 3 ผู้ใช้' });
        const input = screen.getByRole('textbox', { name: /พิมพ์ “ลบถาวร” เพื่อยืนยัน/ });
        expect(input).toHaveFocus();
        expect(confirm).toBeDisabled();

        await user.type(input, 'ลบถาว');
        expect(confirm).toBeDisabled();
        await user.keyboard('{Enter}');
        expect(onConfirm).not.toHaveBeenCalled();

        await user.type(input, 'ร');
        expect(confirm).toBeEnabled();
        await user.click(confirm);
        expect(onConfirm).toHaveBeenCalledTimes(1);
    });

    it('shows details, the warning box and puts focus on Cancel by default', () => {
        render(
            <ConfirmDialog
                open
                tone="danger"
                title="ลบ 2 คอร์ส"
                details={[{ label: 'คอร์ส', value: 'SAF-001, PDP-014' }]}
                warning="ผู้เรียน 18 คนจะเข้าเรียนไม่ได้"
                confirmLabel="ลบ 2 คอร์ส"
                onConfirm={() => {}}
                onCancel={() => {}}
            />,
        );
        expect(screen.getByRole('dialog', { name: 'ลบ 2 คอร์ส' })).toBeInTheDocument();
        expect(screen.getByText('SAF-001, PDP-014')).toBeInTheDocument();
        expect(screen.getByText('ผู้เรียน 18 คนจะเข้าเรียนไม่ได้')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'ยกเลิก' })).toHaveFocus();
    });
});

describe('Toast', () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    function Trigger() {
        const toast = useToast();
        return (
            <button type="button" onClick={() => toast.success('เผยแพร่แล้ว')}>
                เผยแพร่
            </button>
        );
    }

    it('announces in a polite live region, auto-dismisses, pauses on hover and can be closed', async () => {
        const user = userEvent.setup({ advanceTimers: jest.advanceTimersByTime });
        render(
            <ToastProvider>
                <Trigger />
            </ToastProvider>,
        );
        const region = screen.getByRole('status', { name: 'การแจ้งเตือน' });
        expect(region).toHaveAttribute('aria-live', 'polite');

        await user.click(screen.getByRole('button', { name: 'เผยแพร่' }));
        expect(region).toHaveTextContent('เผยแพร่แล้ว');

        // Hovering pauses the timer.
        await user.hover(screen.getByText('เผยแพร่แล้ว'));
        act(() => jest.advanceTimersByTime(10000));
        expect(region).toHaveTextContent('เผยแพร่แล้ว');
        await user.unhover(screen.getByText('เผยแพร่แล้ว'));
        act(() => jest.advanceTimersByTime(4100));
        expect(region).not.toHaveTextContent('เผยแพร่แล้ว');

        // Close button.
        await user.click(screen.getByRole('button', { name: 'เผยแพร่' }));
        expect(region).toHaveTextContent('เผยแพร่แล้ว');
        await user.click(screen.getByRole('button', { name: 'ปิดการแจ้งเตือน' }));
        expect(region).not.toHaveTextContent('เผยแพร่แล้ว');
    });
});
