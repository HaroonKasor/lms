/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen } from '@testing-library/react';
import { ToastProvider } from '@/components/ui/Toast';
import { ToastParam } from './DetailShell';

let mockQuery = '';
const mockReplace = jest.fn();
jest.mock('next/navigation', () => ({
    useSearchParams: () => new URLSearchParams(mockQuery),
    usePathname: () => '/courses/54',
    useRouter: () => ({ replace: mockReplace }),
}));
jest.mock('@/components/shells/LearnerShell', () => function LearnerShell({ children }) {
    return children;
});
jest.mock('@/components/shells/PublicShell', () => function PublicShell({ children }) {
    return children;
});
jest.mock('@/components/auth/SessionExpiredHost', () => function SessionExpiredHost() {
    return null;
});

const renderWith = (query) => {
    mockQuery = query;
    return render(<ToastProvider><ToastParam /></ToastProvider>);
};

beforeEach(() => mockReplace.mockReset());

describe('/courses/[id]?toast=', () => {
    it.each([
        ['toast=not-enrolled', 'ต้องลงทะเบียนหลักสูตรนี้ก่อน'],
        ['toast=not-available', 'หลักสูตรนี้ยังไม่เปิดให้เรียนในช่วงเวลานี้'],
    ])('%s shows its message once and drops the param', async (query, message) => {
        renderWith(`${query}&enroll=1`);
        expect(await screen.findByText(message)).toBeInTheDocument();
        expect(mockReplace).toHaveBeenCalledWith('/courses/54?enroll=1', { scroll: false });
    });

    it('an unknown value shows nothing (the URL never becomes page copy)', () => {
        renderWith('toast=%3Cimg%20src%3Dx%3E');
        expect(screen.queryByRole('listitem')).toBeNull();
        expect(document.querySelector('img')).toBeNull();
        expect(mockReplace).toHaveBeenCalledWith('/courses/54', { scroll: false });
    });

    it('no param → nothing happens', () => {
        renderWith('');
        expect(mockReplace).not.toHaveBeenCalled();
    });
});
