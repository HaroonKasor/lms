/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import QuestionnaireBuilder from './QuestionnaireBuilder';
import QuestionnaireList from './QuestionnaireList';

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard/learn/questionnaire',
    useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };
const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status, code, message = 'x') => Promise.resolve({ ok: false, status, data: null, error: { status, code, message, field: null } });

const QN = {
    id: 7,
    title: 'แบบประเมิน QA',
    enabled: true,
    requiredForCertificate: false,
    sections: [
        {
            id: 1,
            title: '',
            order: 1,
            questions: [
                { id: 10, type: 'SCALE', text: 'เข้าใจง่าย', required: true, order: 1, scaleMinLabel: 'น้อยที่สุด', scaleMaxLabel: 'มากที่สุด', options: [] },
                { id: 11, type: 'TEXT', text: 'ข้อเสนอแนะ', required: false, order: 2, options: [] },
            ],
        },
    ],
};

function routeApi(handlers = {}) {
    apiFetch.mockImplementation((path, options = {}) => {
        const key = `${options.method || 'GET'} ${path.split('?')[0]}`;
        for (const [pattern, handler] of Object.entries(handlers)) if (new RegExp(`^${pattern}$`).test(key)) return handler(path, options);
        if (key === 'GET /api/admin/questionnaires/7') return ok({ questionnaire: QN });
        if (key === 'GET /api/admin/questionnaires/7/results') return ok({ questionnaireId: 7, questions: [{ questionId: 10, type: 'SCALE', counts: { 1: 0, 2: 0, 3: 1, 4: 0, 5: 0 }, average: 3 }, { questionId: 11, type: 'TEXT', answers: [] }] });
        if (key === 'GET /api/admin/questionnaires') return ok({ items: [{ id: 7, title: 'แบบประเมิน QA', questionCount: 2, courseCount: 1, responseCount: 1, enabled: true, updatedAt: null }], total: 1, page: 1, pageSize: 20 });
        return fail(404, 'NOT_FOUND');
    });
}

const wrap = (node) => render(<ToastProvider>{node}</ToastProvider>);

beforeEach(() => jest.clearAllMocks());

describe('builder', () => {
    test('new: validation stops the save, errors are in Thai and the alert counts them', async () => {
        routeApi();
        wrap(<QuestionnaireBuilder user={ADMIN} editId={null} />);
        await userEvent.click(screen.getByRole('button', { name: 'บันทึกแบบสอบถาม' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('ยังบันทึกไม่ได้ มี 2 จุดที่ต้องแก้');
        expect(screen.getByText('กรอกชื่อแบบสอบถาม (ไม่เกิน 200 ตัว)')).toBeInTheDocument();
        expect(screen.getByText('กรอกคำถาม (ไม่เกิน 500 ตัว)')).toBeInTheDocument();
        expect(apiFetch.mock.calls.filter(([, o]) => o?.method === 'POST')).toHaveLength(0);
    });

    test('new: add the 3 types, fill, reorder, then POST the structure', async () => {
        const posts = [];
        routeApi({ 'POST /api/admin/questionnaires': (path, options) => { posts.push(options.body); return ok({ questionnaire: { id: 9 } }, 201); } });
        wrap(<QuestionnaireBuilder user={ADMIN} editId={null} />);
        await userEvent.type(screen.getByLabelText(/^ชื่อแบบสอบถาม/), 'QA 4f แบบทดลอง');
        const q1 = screen.getByRole('article', { name: 'ข้อ 1' });
        await userEvent.type(within(q1).getByLabelText(/^คำถาม/), 'เนื้อหาเข้าใจง่าย');
        await userEvent.click(screen.getByRole('button', { name: 'เลือกข้อเดียว' }));
        const q2 = screen.getByRole('article', { name: 'ข้อ 2' });
        expect(within(q2).getByLabelText(/^คำถาม/)).toHaveFocus();
        await userEvent.type(within(q2).getByLabelText(/^คำถาม/), 'แนะนำเพื่อนไหม');
        await userEvent.type(within(q2).getByLabelText('ตัวเลือก 1'), 'ใช่');
        await userEvent.type(within(q2).getByLabelText('ตัวเลือก 2'), 'ไม่');
        await userEvent.click(screen.getByRole('button', { name: 'ข้อความอิสระ' }));
        await userEvent.type(within(screen.getByRole('article', { name: 'ข้อ 3' })).getByLabelText(/^คำถาม/), 'ข้อเสนอแนะ');
        // move the choice question to the top
        await userEvent.click(screen.getByRole('button', { name: 'เลื่อนข้อ 2 ขึ้น' }));
        expect(within(screen.getByRole('article', { name: 'ข้อ 1' })).getByLabelText(/^คำถาม/)).toHaveValue('แนะนำเพื่อนไหม');
        await userEvent.click(screen.getByRole('switch', { name: 'ต้องตอบก่อนรับใบประกาศ' }));
        await userEvent.click(screen.getByRole('button', { name: 'บันทึกแบบสอบถาม' }));
        await waitFor(() => expect(posts).toHaveLength(1));
        expect(posts[0]).toEqual({
            title: 'QA 4f แบบทดลอง',
            enabled: true,
            requiredForCertificate: true,
            sections: [
                {
                    title: '',
                    questions: [
                        { type: 'CHOICE', text: 'แนะนำเพื่อนไหม', required: true, options: [{ label: 'ใช่' }, { label: 'ไม่' }] },
                        { type: 'SCALE', text: 'เนื้อหาเข้าใจง่าย', required: true, scaleMinLabel: 'น้อยที่สุด', scaleMaxLabel: 'มากที่สุด' },
                        { type: 'TEXT', text: 'ข้อเสนอแนะ', required: false },
                    ],
                },
            ],
        });
        await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/admin-dashboard/learn/questionnaire'));
    }, 30000);

    test('edit: an answered question asks before it is removed; PUT keeps the ids', async () => {
        const puts = [];
        routeApi({ 'PUT /api/admin/questionnaires/7': (path, options) => { puts.push(options.body); return ok({ questionnaire: QN }); } });
        wrap(<QuestionnaireBuilder user={ADMIN} editId="7" />);
        const q1 = await screen.findByRole('article', { name: 'ข้อ 1' });
        await userEvent.click(within(q1).getByRole('button', { name: 'ลบข้อ 1' }));
        const dialog = await screen.findByRole('dialog', { name: 'ลบข้อ 1' });
        expect(within(dialog).getByText(/มีผู้ตอบแบบสอบถามนี้แล้ว/)).toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('button', { name: 'ลบข้อนี้' }));
        // the unanswered TEXT question goes without a dialog
        await userEvent.click(screen.getByRole('button', { name: 'ทำสำเนาข้อ 1' }));
        await userEvent.click(screen.getByRole('button', { name: 'ลบข้อ 2' }));
        expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'บันทึกแบบสอบถาม' }));
        await waitFor(() => expect(puts).toHaveLength(1));
        expect(puts[0].sections[0]).toEqual({ id: 1, title: '', questions: [{ id: 11, type: 'TEXT', text: 'ข้อเสนอแนะ', required: false }] });
    });

    test('edit: 409 ITEM_HAS_ANSWERS is explained in Thai and nothing navigates', async () => {
        routeApi({ 'PUT /api/admin/questionnaires/7': () => fail(409, 'ITEM_HAS_ANSWERS', 'Item has answers') });
        wrap(<QuestionnaireBuilder user={ADMIN} editId="7" />);
        await screen.findByRole('article', { name: 'ข้อ 1' });
        await userEvent.click(screen.getByRole('button', { name: 'บันทึกแบบสอบถาม' }));
        expect(await screen.findByRole('alert')).toHaveTextContent('มีผู้ตอบข้อที่แก้ไปแล้ว');
        expect(mockRouter.push).not.toHaveBeenCalled();
    });

    test('learner preview draws the unsaved form and closes', async () => {
        routeApi();
        wrap(<QuestionnaireBuilder user={ADMIN} editId="7" />);
        await screen.findByRole('article', { name: 'ข้อ 1' });
        await userEvent.click(screen.getByRole('button', { name: 'ดูตัวอย่าง' }));
        const preview = await screen.findByRole('dialog', { name: 'ตัวอย่างฝั่งผู้เรียน' });
        expect(within(preview).getByRole('heading', { name: 'แบบประเมิน QA' })).toBeInTheDocument();
        expect(within(preview).getByText(/1\. เข้าใจง่าย/)).toBeInTheDocument();
        expect(within(preview).getByRole('button', { name: 'ส่งแบบสอบถาม' })).toBeDisabled();
        await userEvent.click(within(preview).getByRole('button', { name: 'ปิดตัวอย่าง' }));
        expect(screen.queryByRole('dialog', { name: 'ตัวอย่างฝั่งผู้เรียน' })).not.toBeInTheDocument();
    });

    test('unknown id → not found', async () => {
        routeApi({ 'GET /api/admin/questionnaires/7': () => fail(404, 'NOT_FOUND') });
        wrap(<QuestionnaireBuilder user={ADMIN} editId="7" />);
        expect(await screen.findByText('ไม่พบแบบสอบถามนี้')).toBeInTheDocument();
    });
});

describe('list', () => {
    test('toggle PATCHes enabled and reverts on failure; delete confirms with counts', async () => {
        const patches = [];
        const deletes = [];
        routeApi({
            'PATCH /api/admin/questionnaires/7': (path, options) => { patches.push(options.body); return fail(403, 'FORBIDDEN', 'แก้ได้เฉพาะของตัวเอง'); },
            'DELETE /api/admin/questionnaires/7': (path) => { deletes.push(path); return ok({ ok: true, responseCount: 1 }); },
        });
        wrap(<QuestionnaireList user={ADMIN} />);
        const toggle = await screen.findByRole('switch', { name: 'เปิดใช้งาน แบบประเมิน QA' });
        await userEvent.click(toggle);
        await waitFor(() => expect(patches).toEqual([{ enabled: false }]));
        expect(await screen.findByText('แก้ได้เฉพาะของตัวเอง')).toBeInTheDocument();
        expect(toggle).toBeChecked();
        await userEvent.click(within(screen.getByRole('table')).getAllByRole('button', { name: /แบบประเมิน QA/ }).find((b) => b.getAttribute('aria-haspopup')));
        await userEvent.click(await screen.findByRole('menuitem', { name: 'ลบ' }));
        const dialog = await screen.findByRole('dialog', { name: 'ลบแบบสอบถามนี้' });
        expect(within(dialog).getByText('1 คอร์ส')).toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('button', { name: 'ลบแบบสอบถาม' }));
        await waitFor(() => expect(deletes).toEqual(['/api/admin/questionnaires/7']));
    });

    test('search sends q only from 2 characters', async () => {
        routeApi();
        wrap(<QuestionnaireList user={ADMIN} />);
        await screen.findByText('แบบประเมิน QA');
        await userEvent.type(screen.getByRole('searchbox', { name: 'ค้นหาแบบสอบถาม' }), 'ก');
        expect(screen.getByText('พิมพ์อย่างน้อย 2 ตัวอักษร')).toBeInTheDocument();
        await userEvent.type(screen.getByRole('searchbox', { name: 'ค้นหาแบบสอบถาม' }), 'ข');
        await waitFor(() => expect(apiFetch.mock.calls.some(([path]) => path.includes('q=%E0%B8%81%E0%B8%82'))).toBe(true));
    });
});
