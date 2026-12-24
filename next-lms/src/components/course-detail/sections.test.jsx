/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { apiFetch } from '@/lib/client/apiFetch';
import { Faq, Hero, Outcomes } from './sections';
import { courseJsonLd, serializeJsonLd } from './jsonLd';
import LoginModal, { loginFailureMessage } from './LoginModal';
import { ToastProvider } from '@/components/ui/Toast';

jest.mock('next/navigation', () => ({
    useRouter: () => ({ refresh: jest.fn(), replace: jest.fn(), push: jest.fn() }),
    usePathname: () => '/courses/46',
}));
jest.mock('@/lib/auth', () => ({ saveUser: jest.fn() }));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const evil = '<img src=x onerror="alert(1)"><script>alert(2)</script>[click](javascript:alert(3))';
const course = {
    id: 46,
    title: 'คอร์ส </script><script>alert(1)</script>',
    outcomeLine: 'เรียนจบแล้วทำได้',
    description: evil,
    learningOutcomes: ['<b>ข้อหนึ่ง</b>', 'ข้อสอง'],
    language: 'th',
    level: 'beginner',
    estimatedMinutes: 108,
    hasCertificate: true,
    ratingAvg: 4.6,
    ratingCount: 126,
    learnerCount: 1240,
    category: { id: 1, name: 'ทักษะดิจิทัล', slug: 'digital' },
    curriculum: [{ id: 1, title: 'บท 1', isPreview: true }],
    instructors: [{ id: 3, name: 'ปวีณา ทองดี', avatar: null }],
    prerequisites: [{ id: 9, title: 'Excel พื้นฐาน' }],
};

describe('course description renders safely', () => {
    it('no HTML injection from description, outcomes or title', () => {
        const { container } = render(<><Hero course={course} /><Outcomes course={course} /></>);
        expect(container.querySelector('script')).toBeNull();
        expect(container.querySelector('img[src="x"]')).toBeNull();
        expect(container.querySelector('b')).toBeNull();
        expect(container.querySelector('a[href^="javascript"]')).toBeNull();
        expect(screen.getByText('<b>ข้อหนึ่ง</b>')).toBeInTheDocument();
        expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent('คอร์ส </script><script>alert(1)</script>');
    });

    it('hero facts and rating come from the data', () => {
        render(<Hero course={course} />);
        expect(screen.getByText('1 บทเรียน')).toBeInTheDocument();
        expect(screen.getByText('1 ชม. 48 น.')).toBeInTheDocument();
        expect(screen.getByText('ระดับเริ่มต้น')).toBeInTheDocument();
        expect(screen.getByText('มีใบประกาศ')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: '126 รีวิว' })).toHaveAttribute('href', '/courses/46/reviews');
        expect(screen.getByText('1,240 คนเรียน')).toBeInTheDocument();
    });

    it('FAQ lists prerequisites as links and the approval rule', () => {
        render(<Faq course={course} rounds={[{ id: 1, approval: true }]} />);
        expect(screen.getByRole('link', { name: 'Excel พื้นฐาน' })).toHaveAttribute('href', '/courses/9');
        expect(screen.getByText(/ต้องรอผู้ดูแลอนุมัติก่อน/)).toBeInTheDocument();
    });
});

describe('JSON-LD', () => {
    it('cannot break out of the script tag', () => {
        const text = serializeJsonLd(courseJsonLd(course, { siteUrl: 'https://goskillup.example' }));
        expect(text).not.toMatch(/<|>|&/);
        expect(text).not.toContain(' ');
        const parsed = JSON.parse(text);
        expect(parsed['@type']).toBe('Course');
        expect(parsed.url).toBe('https://goskillup.example/courses/46');
        expect(parsed.aggregateRating.ratingCount).toBe(126);
        expect(parsed.description).not.toMatch(/<script/);
        expect(serializeJsonLd({ a: `x${String.fromCharCode(0x2028)}y` })).toBe('{"a":"x\\u2028y"}');
    });
});

describe('login modal', () => {
    it('maps login failures to Thai text, 401 and 403 differently', () => {
        expect(loginFailureMessage({ status: 401 })).toBe('ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง หากลองหลายครั้งแล้ว กรุณารอสักครู่ หรือใช้ “ลืมรหัสผ่าน”');
        expect(loginFailureMessage({ status: 403, error: { code: 'EMAIL_NOT_VERIFIED' } })).toContain('ยืนยันอีเมล');
        expect(loginFailureMessage({ status: 429 })).toBe('มีการเข้าสู่ระบบจากเครือข่ายนี้จำนวนมาก กรุณารอสักครู่');
    });

    it('never links off-site even with a hostile next', () => {
        render(<ToastProvider><LoginModal open onClose={() => {}} course={course} nextPath="//evil.example/steal" /></ToastProvider>);
        const google = screen.getByRole('link', { name: 'ดำเนินการต่อด้วย Google' }).getAttribute('href');
        expect(google).toBe(`/api/auth/google/start?next=${encodeURIComponent('/courses/46')}&rm=0`);
        expect(screen.getByRole('link', { name: 'สมัครฟรี' })).toHaveAttribute('href', `/register?next=${encodeURIComponent('/courses/46')}`);
    });

    it('signs in through /api/auth/login and returns to the validated course page', async () => {
        const user = userEvent.setup();
        const assign = jest.fn();
        apiFetch.mockResolvedValueOnce({ ok: true, status: 200, data: { success: true, user: { id: 5 } } });
        render(<ToastProvider><LoginModal open onClose={() => {}} course={course} nextPath="/courses/46?enroll=1" navigate={assign} /></ToastProvider>);
        await user.type(screen.getByLabelText(/^อีเมล/, { selector: 'input' }), 'demo-learner');
        await user.type(screen.getByLabelText(/^รหัสผ่าน/, { selector: 'input' }), 'secret-pass');
        await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบและลงทะเบียน' }));
        expect(apiFetch).toHaveBeenCalledWith('/api/auth/login', expect.objectContaining({ method: 'POST', body: { username: 'demo-learner', password: 'secret-pass', rememberMe: false } }));
        expect(assign).toHaveBeenCalledWith('/courses/46?enroll=1');
    });

    it('empty fields never call the API', async () => {
        const user = userEvent.setup();
        apiFetch.mockClear();
        render(<ToastProvider><LoginModal open onClose={() => {}} course={course} nextPath="/courses/46?enroll=1" /></ToastProvider>);
        await user.click(screen.getByRole('button', { name: 'เข้าสู่ระบบและลงทะเบียน' }));
        expect(apiFetch).not.toHaveBeenCalled();
        expect(await screen.findByText('กรอกอีเมลและรหัสผ่าน')).toBeInTheDocument();
    });
});
