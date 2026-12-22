/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, within } from '@testing-library/react';
import { CourseCard, ContinueCard } from './CourseCard';
import PathCard from './PathCard';
import CertificateCard from './CertificateCard';
import { ToastProvider } from './Toast';

// Shape of GET /api/catalog/courses items (docs/specs/phase1-public.md).
const apiCourse = {
    id: 12,
    title: 'Excel เพื่อการทำงาน',
    description: '...',
    category: { id: 3, name: 'Office' },
    level: 'beginner',
    format: 'media',
    free: true,
    instructors: [{ id: 4, name: 'ครูเอ' }],
    coverUrl: null,
    estimatedMinutes: 90,
    enrollmentCount: 18,
};

describe('CourseCard', () => {
    it('renders straight from the catalogue API shape as one link', () => {
        render(<CourseCard course={apiCourse} />);
        const link = screen.getByRole('link');
        expect(link).toHaveAttribute('href', '/courses/12');
        expect(within(link).getByRole('heading', { name: 'Excel เพื่อการทำงาน' })).toBeInTheDocument();
        expect(link).toHaveTextContent('Office · เริ่มต้น');
        expect(link).toHaveTextContent('1 ชม. 30 น.');
        expect(link).toHaveTextContent('18 คนเรียน');
        expect(link).toHaveTextContent('ฟรี');
        // No nested interactive elements inside the link.
        expect(within(link).queryAllByRole('button')).toHaveLength(0);
        expect(within(link).queryAllByRole('link')).toHaveLength(0);
        // Missing cover → fallback block, no broken <img>.
        expect(link.querySelector('img')).toBeNull();
    });

    it('shows rating and lesson count when provided', () => {
        render(<CourseCard course={{ ...apiCourse, free: false, lessonCount: 7, rating: 4.4, ratingCount: 57 }} />);
        const link = screen.getByRole('link');
        expect(link).toHaveTextContent('7 คลิป · 1 ชม. 30 น.');
        expect(link).toHaveTextContent('4.4 จาก 5');
        expect(link).toHaveTextContent('(57)');
        expect(link).not.toHaveTextContent('ฟรี');
    });

    it('shows progress when enrolled', () => {
        render(<CourseCard course={apiCourse} status="enrolled" progress={{ percent: 42, done: 4, total: 9 }} />);
        expect(screen.getByText('เรียนแล้ว 42%')).toBeInTheDocument();
        expect(screen.getByText('คลิป 4 จาก 9')).toBeInTheDocument();
        expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '42');
        expect(screen.queryByText('ฟรี')).not.toBeInTheDocument();
    });

    it('shows the completed state with a full bar', () => {
        render(<CourseCard course={apiCourse} status="completed" />);
        expect(screen.getAllByText('เรียนจบแล้ว')).toHaveLength(2); // cover badge + progress label
        expect(screen.getByRole('progressbar')).toHaveAttribute('aria-valuenow', '100');
    });

    it('shows the approval-pending badge', () => {
        render(<CourseCard course={apiCourse} status="pending" />);
        expect(screen.getByText('รออนุมัติ')).toBeInTheDocument();
        expect(screen.queryByRole('progressbar')).not.toBeInTheDocument();
    });

    it('uses the given cover image', () => {
        render(<CourseCard course={{ ...apiCourse, coverUrl: '/covers/excel.webp' }} />);
        expect(screen.getByRole('link').querySelector('img')).not.toBeNull();
    });
});

describe('ContinueCard', () => {
    it('has a continue action and a link to the course', () => {
        render(
            <ContinueCard
                course={apiCourse}
                progress={{ percent: 42 }}
                nextLesson={{ label: 'คลิป 4 จาก 9 · วิธีใช้ IF ซ้อนกัน' }}
                remaining={{ lessons: 5, minutes: 48 }}
            />,
        );
        expect(screen.getByRole('link', { name: 'เรียนต่อ' })).toHaveAttribute('href', '/courses/12/learn');
        expect(screen.getByRole('link', { name: 'ดูหน้าคอร์ส' })).toHaveAttribute('href', '/courses/12');
        expect(screen.getByText('เหลืออีก 5 คลิป · ประมาณ 48 น.')).toBeInTheDocument();
    });
});

describe('PathCard and CertificateCard', () => {
    it('path card is one link and reports progress', () => {
        render(<PathCard path={{ id: 3, title: 'พนักงานออฟฟิศยุคดิจิทัล', courseCount: 4, estimatedMinutes: 358, level: 'beginner', completedCount: 1 }} />);
        const link = screen.getByRole('link');
        expect(link).toHaveAttribute('href', '/paths/3');
        expect(link).toHaveTextContent('4 คอร์ส · 5 ชม. 58 น. · เริ่มต้น');
        expect(link).toHaveTextContent('เรียนจบ 1 จาก 4 คอร์ส');
    });

    it('certificate card shows the BE date, code and actions', () => {
        render(
            <ToastProvider>
                <CertificateCard
                    certificate={{
                        code: 'GSU-69-04821',
                        title: 'Excel พื้นฐานสำหรับงานประจำวัน',
                        issuedAt: '2026-10-14',
                        viewHref: '/certificates/GSU-69-04821',
                        pdfHref: '/api/certificates/GSU-69-04821/pdf',
                        verifyUrl: 'https://example.test/verify/GSU-69-04821',
                    }}
                />
            </ToastProvider>,
        );
        expect(screen.getByText('ออกเมื่อ 14 ต.ค. 2569')).toBeInTheDocument();
        // Once in the drawn preview, once as the verification code.
        expect(screen.getAllByText('GSU-69-04821')).toHaveLength(2);
        expect(screen.getByRole('link', { name: 'ดูใบประกาศ Excel พื้นฐานสำหรับงานประจำวัน' })).toBeInTheDocument();
        expect(screen.getByRole('link', { name: /ดาวน์โหลด PDF/ })).toHaveAttribute('download');
        expect(screen.getByRole('button', { name: 'แชร์' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'คัดลอกลิงก์ตรวจสอบ' })).toBeInTheDocument();
    });
});
