/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen } from '@testing-library/react';
import { ToastProvider } from '@/components/ui/Toast';
import NotFound from './not-found';
import MaintenancePage from './maintenance/page';
import ErrorContent from '@/components/shells/ErrorContent';
import { formatMaintenanceTime } from '@/components/shells/maintenanceTime';

jest.mock('next/navigation', () => ({
    usePathname: () => '/xyz',
    useRouter: () => ({ push: jest.fn() }),
}));
jest.mock('next/server', () => ({ connection: jest.fn(async () => undefined) }));

describe('404 page', () => {
    it('renders the title, search and the two ways out', () => {
        render(
            <ToastProvider>
                <NotFound />
            </ToastProvider>,
        );
        expect(screen.getByRole('heading', { level: 1, name: 'ไม่พบหน้านี้' })).toBeInTheDocument();
        expect(screen.getByText('ข้อผิดพลาด 404')).toBeInTheDocument();
        const search = screen.getAllByRole('searchbox', { name: 'ค้นหาคอร์ส' })[0];
        expect(search.closest('form')).toHaveAttribute('action', '/courses');
        expect(screen.getByRole('link', { name: 'กลับหน้าแรก' })).toHaveAttribute('href', '/');
        expect(screen.getByRole('link', { name: 'ดูคอร์สทั้งหมด' })).toHaveAttribute('href', '/courses');
    });
});

describe('500 content', () => {
    it('shows a reference from error.digest and never the message', () => {
        const error = Object.assign(new Error('DB password is hunter2 at /srv/app.js:12'), { digest: '7f3k2q9dabcdef99' });
        render(<ErrorContent error={error} onRetry={() => {}} />);
        expect(screen.getByRole('heading', { level: 1, name: 'ระบบขัดข้อง' })).toBeInTheDocument();
        expect(screen.getByText('ERR-7F3K2Q9DABCD')).toBeInTheDocument();
        expect(document.body).not.toHaveTextContent('hunter2');
        expect(screen.getByRole('link', { name: 'ติดต่อเรา' })).toHaveAttribute('href', '/contact?topic=technical&ref=ERR-7F3K2Q9DABCD');
    });

    it('hides the reference row when there is no digest', () => {
        render(<ErrorContent error={new Error('x')} onRetry={() => {}} />);
        expect(screen.queryByText('รหัสอ้างอิง')).not.toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'ลองใหม่' })).toBeInTheDocument();
    });
});

describe('maintenance page', () => {
    const original = process.env.MAINTENANCE_UNTIL;
    afterEach(() => {
        if (original === undefined) delete process.env.MAINTENANCE_UNTIL;
        else process.env.MAINTENANCE_UNTIL = original;
    });

    // The page reads the env on every request, so one import is enough.
    async function renderPage() {
        render(await MaintenancePage());
    }

    it('shows the expected return time in Thai, Buddhist era, Bangkok time', async () => {
        process.env.MAINTENANCE_UNTIL = '2026-10-27T19:00:00.000Z'; // 28 Oct 2026, 02:00 in Bangkok
        await renderPage();
        expect(screen.getByRole('heading', { level: 1, name: 'ปิดปรับปรุงระบบชั่วคราว' })).toBeInTheDocument();
        expect(screen.getByText('คาดว่ากลับมา')).toBeInTheDocument();
        expect(screen.getByText('28 ต.ค. 2569 · 02:00 น.')).toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('สถานะ: กำลังปรับปรุง');
        expect(screen.getByRole('link', { name: 'สำหรับผู้ดูแลระบบ' })).toHaveAttribute('href', '/login');
        // No menu: only the logo link and the admin link.
        expect(screen.queryByRole('navigation')).not.toBeInTheDocument();
    });

    it('shows only the status when MAINTENANCE_UNTIL is missing or invalid', async () => {
        delete process.env.MAINTENANCE_UNTIL;
        await renderPage();
        expect(screen.queryByText('คาดว่ากลับมา')).not.toBeInTheDocument();
        expect(screen.getByRole('status')).toHaveTextContent('สถานะ: กำลังปรับปรุง');
    });

    it('formats times in the Bangkok time zone', () => {
        expect(formatMaintenanceTime('2026-10-27T19:00:00Z')).toEqual({ date: '28 ต.ค. 2569', time: '02:00' });
        expect(formatMaintenanceTime('not a date')).toBeNull();
    });
});
