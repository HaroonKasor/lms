/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { fireEvent, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import UnsavedChangesGuard from './UnsavedChangesGuard';

const mockRouter = { push: jest.fn() };
jest.mock('next/navigation', () => ({ useRouter: () => mockRouter }));

beforeEach(() => jest.clearAllMocks());

test('with unsaved edits, a same-site link asks first and only navigates on "ออกโดยไม่บันทึก"', async () => {
    render(
        <>
            <UnsavedChangesGuard when />
            <a href="/admin-dashboard/learn/course">คอร์ส</a>
        </>,
    );
    await userEvent.click(screen.getByRole('link', { name: 'คอร์ส' }));
    expect(screen.getByRole('dialog', { name: 'ออกจากหน้านี้โดยไม่บันทึก' })).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'อยู่ต่อ' }));
    expect(mockRouter.push).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('link', { name: 'คอร์ส' }));
    await userEvent.click(screen.getByRole('button', { name: 'ออกโดยไม่บันทึก' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/admin-dashboard/learn/course');
});

test('reload / close asks through beforeunload only while dirty', () => {
    const { rerender } = render(<UnsavedChangesGuard when />);
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
    rerender(<UnsavedChangesGuard when={false} />);
    const clean = new Event('beforeunload', { cancelable: true });
    fireEvent(window, clean);
    expect(clean.defaultPrevented).toBe(false);
});

test('optional title and details replace the defaults in the dialog', async () => {
    render(
        <>
            <UnsavedChangesGuard when title="ออกโดยไม่บันทึก 2 หน้า?" details={[{ label: 'บทเรียน', value: 'ทดสอบ' }]} />
            <a href="/admin-dashboard/x">x</a>
        </>,
    );
    await userEvent.click(screen.getByRole('link', { name: 'x' }));
    expect(screen.getByRole('dialog', { name: 'ออกโดยไม่บันทึก 2 หน้า?' })).toBeInTheDocument();
    expect(screen.getByText('ทดสอบ')).toBeInTheDocument();
});
