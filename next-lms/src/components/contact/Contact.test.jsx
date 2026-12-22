/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import ContactForm from './ContactFormPanel';
import { composeMessage, initialMessage, initialTopic, mapContactError, parseRef, validateContact } from './contactRules';

jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));
const { apiFetch } = jest.requireMock('@/lib/client/apiFetch');

const topics = [
    { id: 'general', label: 'สอบถามข้อมูลทั่วไป' },
    { id: 'organization', label: 'สนใจใช้งานระบบในองค์กร' },
    { id: 'technical', label: 'ปัญหาทางเทคนิค' },
    { id: 'certificate', label: 'ใบประกาศนียบัตร' },
    { id: 'pdpa', label: 'ขอลบข้อมูลส่วนบุคคล (PDPA)' },
];

const setup = (props = {}) => {
    const user = userEvent.setup();
    render(
        <ToastProvider>
            <ContactForm topics={topics} {...props} />
        </ToastProvider>,
    );
    return user;
};

async function fillValid(user) {
    await user.type(screen.getByRole('textbox', { name: /ชื่อ-นามสกุล/ }), 'สมชาย ใจดี');
    await user.type(screen.getByRole('textbox', { name: /อีเมล/ }), 'somchai@example.com');
    await user.type(screen.getByRole('textbox', { name: /ข้อความ/ }), 'ช่วยตรวจสอบบัญชีหน่อย');
    await user.click(screen.getByRole('checkbox'));
}

beforeEach(() => apiFetch.mockReset());

describe('contact rules', () => {
    it('preselects a real ?topic=, technical for an error ref, nothing otherwise', () => {
        expect(initialTopic(topics, 'pdpa', null)).toBe('pdpa');
        expect(initialTopic(topics, 'nope', null)).toBe('');
        expect(initialTopic(topics, '', 'ERR-AB12')).toBe('technical');
        expect(initialTopic(topics, 'organization', 'ERR-AB12')).toBe('organization');
    });

    it('accepts only well-formed 500-page references', () => {
        expect(parseRef('ERR-ab12cd')).toBe('ERR-AB12CD');
        expect(parseRef('ERR-<script>')).toBeNull();
        expect(parseRef('x'.repeat(50))).toBeNull();
        expect(parseRef(['ERR-1'])).toBeNull();
        expect(initialMessage('ERR-AB12')).toBe('รหัสอ้างอิง: ERR-AB12\n');
    });

    it('validates like the API and needs consent', () => {
        expect(validateContact({ topic: '', name: '', email: 'a@b', message: 'abc', consent: false })).toEqual({
            topic: 'เลือกเรื่องที่ติดต่อ',
            name: 'กรอกชื่อ-นามสกุล',
            email: 'รูปแบบอีเมลไม่ถูกต้อง เช่น name@example.com',
            message: 'เขียนรายละเอียดอย่างน้อย 5 ตัวอักษร',
            consent: 'ติ๊กยินยอมก่อนส่งข้อความ',
        });
        expect(validateContact({ topic: 'organization', name: 'ก', email: 'a@b.co', message: 'สวัสดีครับ', consent: true })).toEqual({
            orgName: 'กรอกชื่อองค์กร',
            learners: 'เลือกจำนวนผู้เรียนโดยประมาณ',
        });
        expect(validateContact({ topic: 'general', name: 'ก', email: 'a@b.co', message: 'x'.repeat(5001), consent: true }).message).toBe('ข้อความยาวได้ไม่เกิน 5,000 ตัวอักษร');
    });

    it('puts optional fields the API has no column for into the message', () => {
        expect(composeMessage({ topic: 'organization', phone: '081 234 5678', orgName: 'บริษัท ก', learners: '21–50 คน', message: ' อบรมพนักงาน ' })).toBe(
            'เบอร์โทรศัพท์: 081 234 5678\nชื่อองค์กร: บริษัท ก\nจำนวนผู้เรียนโดยประมาณ: 21–50 คน\n\nอบรมพนักงาน',
        );
        expect(composeMessage({ topic: 'general', orgName: 'ignored', message: 'hi there' })).toBe('hi there');
    });

    it('maps API field codes inline and the rest to a toast', () => {
        expect(mapContactError({ status: 400, code: 'INVALID_EMAIL', field: 'email' })).toEqual({ fields: { email: 'รูปแบบอีเมลไม่ถูกต้อง เช่น name@example.com' } });
        expect(mapContactError({ status: 400, code: 'INVALID_NAME' })).toEqual({ fields: { name: 'กรอกชื่อ-นามสกุล' } });
        expect(mapContactError({ status: 429, code: 'RATE_LIMITED', retryAfter: 125 })).toEqual({ toast: 'ส่งข้อความบ่อยเกินไป ลองใหม่ในอีก 3 นาที' });
        expect(mapContactError({ status: 0, code: 'NETWORK_ERROR' })).toEqual({ toast: 'เชื่อมต่อไม่ได้ ตรวจสอบอินเทอร์เน็ตแล้วลองใหม่' });
        expect(mapContactError({ status: 500, code: 'INTERNAL_ERROR' })).toEqual({ toast: 'ส่งข้อความไม่สำเร็จ ลองใหม่อีกครั้ง' });
    });
});

describe('ContactForm', () => {
    it('preselects the topic and prefills the error reference', () => {
        setup({ defaultTopic: 'technical', reference: 'ERR-AB12' });
        expect(screen.getByRole('radio', { name: 'ปัญหาทางเทคนิค' })).toBeChecked();
        expect(screen.getByRole('textbox', { name: /ข้อความ/ })).toHaveValue('รหัสอ้างอิง: ERR-AB12\n');
    });

    it('shows inline errors (B10.2) and sends nothing when invalid', async () => {
        const user = setup({ defaultTopic: 'general' });
        await user.click(screen.getByRole('button', { name: 'ส่งข้อความ' }));
        expect(screen.getByText('กรอกชื่อ-นามสกุล')).toBeInTheDocument();
        expect(screen.getByText('ติ๊กยินยอมก่อนส่งข้อความ')).toBeInTheDocument();
        expect(screen.getByRole('textbox', { name: /ชื่อ-นามสกุล/ })).toHaveAttribute('aria-invalid', 'true');
        expect(screen.getByRole('textbox', { name: /ชื่อ-นามสกุล/ })).toHaveFocus();
        expect(apiFetch).not.toHaveBeenCalled();
    });

    it('organization topic shows the organisation fields', async () => {
        const user = setup({ defaultTopic: 'general' });
        expect(screen.queryByRole('textbox', { name: /ชื่อองค์กร/ })).not.toBeInTheDocument();
        await user.click(screen.getByRole('radio', { name: 'สนใจใช้งานระบบในองค์กร' }));
        expect(screen.getByRole('textbox', { name: /ชื่อองค์กร/ })).toBeInTheDocument();
        expect(screen.getByRole('combobox', { name: /จำนวนผู้เรียนโดยประมาณ/ })).toBeInTheDocument();
    });

    it('maps a server field error back inline', async () => {
        apiFetch.mockResolvedValue({ ok: false, status: 400, error: { status: 400, code: 'INVALID_EMAIL', field: 'email' } });
        const user = setup({ defaultTopic: 'general' });
        await fillValid(user);
        await user.click(screen.getByRole('button', { name: 'ส่งข้อความ' }));
        expect(await screen.findByText('รูปแบบอีเมลไม่ถูกต้อง เช่น name@example.com')).toBeInTheDocument();
    });

    it('sends the API shape and shows the sent state (B10.3)', async () => {
        apiFetch.mockResolvedValue({ ok: true, status: 200, data: { success: true } });
        const user = setup({ defaultTopic: 'pdpa' });
        await fillValid(user);
        await user.click(screen.getByRole('button', { name: 'ส่งข้อความ' }));
        expect(apiFetch).toHaveBeenCalledWith('/api/contact', { method: 'POST', body: { topic: 'pdpa', name: 'สมชาย ใจดี', email: 'somchai@example.com', message: 'ช่วยตรวจสอบบัญชีหน่อย' } });
        const card = (await screen.findByRole('heading', { name: 'ส่งข้อความแล้ว' })).closest('section');
        expect(within(card).getByRole('heading', { name: 'ส่งข้อความแล้ว' })).toBeInTheDocument();
        expect(within(card).getByText('ขอลบข้อมูลส่วนบุคคล (PDPA)')).toBeInTheDocument();
        expect(within(card).getByText(/somchai@example.com/)).toBeInTheDocument();
    });

    it('a filled honeypot never reaches the API', async () => {
        const user = setup({ defaultTopic: 'general' });
        await fillValid(user);
        await user.type(document.getElementById('contact-website'), 'spam.example');
        await user.click(screen.getByRole('button', { name: 'ส่งข้อความ' }));
        expect(apiFetch).not.toHaveBeenCalled();
        expect(await screen.findByRole('heading', { name: 'ส่งข้อความแล้ว' })).toBeInTheDocument();
    });

    it('429 becomes a toast with the wait', async () => {
        apiFetch.mockResolvedValue({ ok: false, status: 429, error: { status: 429, code: 'RATE_LIMITED', retryAfter: 600 } });
        const user = setup({ defaultTopic: 'general' });
        await fillValid(user);
        await user.click(screen.getByRole('button', { name: 'ส่งข้อความ' }));
        expect(await screen.findByText('ส่งข้อความบ่อยเกินไป ลองใหม่ในอีก 10 นาที')).toBeInTheDocument();
    });
});
