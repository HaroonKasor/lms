/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import CourseWizard from './CourseWizard';
import { fieldErrorFromApi } from '../form';

// The wizard renders many fields; typing is slow when the whole suite runs in parallel.
jest.setTimeout(20000);

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard/learn/course',
    useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };
const INSTRUCTOR = { id: 37, username: 'demo-instructor', fullName: 'อาจารย์ สาธิต', role: 'instructor' };
const INSTRUCTORS = [{ value: '36', label: 'ผู้ดูแล สาธิต' }, { value: '37', label: 'อาจารย์ สาธิต' }];

const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status, code, field = null) => Promise.resolve({ ok: false, status, data: null, error: { status, code, message: 'English text', field } });

const DRAFT = {
    id: 99,
    courseCode: 'QA-99',
    title: 'คอร์สทดสอบ',
    titleEn: 'Test course',
    categoryId: 22,
    authoringType: 'CLASSROOM',
    authoringStatus: 'inactive',
    authoringVisibility: 'hidden',
    authoringApproval: null,
    authoringCertificate: null,
    description: 'รายละเอียด',
    instructorIds: [37],
    prerequisiteCourseIds: [],
    cohorts: [],
};

let calls;
function routeApi(handlers = {}) {
    calls = [];
    apiFetch.mockImplementation((path, options = {}) => {
        const method = options.method || 'GET';
        const key = `${method} ${path.split('?')[0]}`;
        calls.push({ key, body: options.body });
        for (const [pattern, handler] of Object.entries(handlers)) {
            if (new RegExp(`^${pattern}$`).test(key)) return handler(path, options);
        }
        if (key === 'GET /api/categories') return ok([{ id: 22, name: 'ความปลอดภัย', isActive: true }]);
        if (key === 'GET /api/admin/media/courses') return ok([]);
        if (key === 'GET /api/admin/question-bank/banks') return ok({ banks: [] });
        if (key === 'GET /api/admin/questionnaires') return ok({ items: [] });
        if (key === 'GET /api/admin/certificate-templates') return ok({ items: [{ id: 1, name: 'GoSkillUp default certificate', isDefault: true }, { id: 2, name: 'แม่แบบ B', isDefault: false }] });
        if (key === 'GET /api/admin/courses') return ok({ courses: [] });
        if (key === 'GET /api/quizzes') return ok([]);
        if (key === 'GET /api/admin/courses/99') return ok({ course: DRAFT });
        return fail(404, 'NOT_FOUND');
    });
}
const sent = (key) => calls.filter((c) => c.key === key);

function renderWizard(props = {}) {
    return render(
        <ToastProvider>
            <CourseWizard user={ADMIN} editId={null} step={1} instructorOptions={INSTRUCTORS} {...props} />
        </ToastProvider>,
    );
}

beforeEach(() => {
    jest.clearAllMocks();
    window.history.replaceState(null, '', '/admin-dashboard/learn/course?new=1');
    window.scrollTo = jest.fn();
    Element.prototype.scrollIntoView = jest.fn();
});

async function fillBasics() {
    await userEvent.click(screen.getByRole('radio', { name: 'ห้องเรียน' }));
    await userEvent.type(screen.getByLabelText(/รหัสคอร์ส/), 'QA-99');
    await userEvent.click(screen.getByRole('combobox', { name: /หมวดหมู่/ }));
    await userEvent.click(await screen.findByRole('option', { name: 'ความปลอดภัย' }));
    await userEvent.type(screen.getByLabelText(/ชื่อคอร์ส \(ไทย\)/), 'คอร์สทดสอบ');
    await userEvent.type(screen.getByLabelText(/ชื่อคอร์ส \(อังกฤษ\)/), 'Test course');
}

describe('step 1', () => {
    test('validation: every missing field is flagged inline, a toast counts them, nothing is sent', async () => {
        routeApi();
        renderWizard();
        await userEvent.click(screen.getByRole('button', { name: 'ถัดไป' }));
        expect(await screen.findByText('บันทึกไม่ได้ ต้องแก้ 5 ช่องในขั้นที่ 1')).toBeInTheDocument();
        expect(screen.getByText('เลือกประเภทคอร์ส')).toBeInTheDocument();
        expect(screen.getByText('กรอกชื่อคอร์ส (ไทย)')).toBeInTheDocument();
        expect(sent('POST /api/admin/courses/draft')).toHaveLength(0);
    });

    test('TinCan is shown but locked', () => {
        routeApi();
        renderWizard();
        expect(screen.getByRole('radio', { name: /TinCan/ })).toHaveAttribute('aria-disabled', 'true');
    });

    test('draft save creates the course as a draft, then the URL becomes the edit URL', async () => {
        const onCreated = jest.fn();
        routeApi({ 'POST /api/admin/courses/draft': () => ok({ course: { ...DRAFT } }, 201) });
        renderWizard({ onCreated });
        await fillBasics();
        await userEvent.click(screen.getByRole('button', { name: 'บันทึกร่าง' }));
        expect(await screen.findByText('บันทึกร่างแล้ว')).toBeInTheDocument();
        const [post] = sent('POST /api/admin/courses/draft');
        expect(post.body).toMatchObject({ saveDraft: true, type: 'CLASSROOM', courseCode: 'QA-99', categoryId: 22, title: 'คอร์สทดสอบ', titleEn: 'Test course', instructorIds: [36] });
        expect(post.body).not.toHaveProperty('status');
        expect(onCreated).toHaveBeenCalledWith('99');
        expect(window.location.search).toBe('?edit=99&step=1');
    });

    test('"ถัดไป" saves step 1 and moves to step 2; a server field error comes back inline in Thai', async () => {
        routeApi({ 'POST /api/admin/courses/draft': () => fail(400, 'INVALID_TITLE_EN', 'titleEn') });
        renderWizard();
        await fillBasics();
        await userEvent.click(screen.getByRole('button', { name: 'ถัดไป' }));
        expect(await screen.findByText('กรอกชื่อคอร์ส (อังกฤษ)')).toBeInTheDocument();
        expect(screen.queryByText('English text')).not.toBeInTheDocument();

        routeApi({ 'POST /api/admin/courses/draft': () => ok({ course: { ...DRAFT } }, 201) });
        await userEvent.click(screen.getByRole('button', { name: 'ถัดไป' }));
        await waitFor(() => expect(window.location.search).toBe('?edit=99&step=2'));
    });
});

describe('step 2', () => {
    test('saving without publishing choices points at the four radios (L-B2.5)', async () => {
        routeApi();
        renderWizard({ editId: '99', step: 2 });
        await screen.findByRole('heading', { name: 'การเผยแพร่' });
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        expect(await screen.findByText('บันทึกไม่ได้ ต้องเลือก 4 ช่องในการเผยแพร่')).toBeInTheDocument();
        expect(screen.getByText('เลือกสถานะ')).toBeInTheDocument();
        expect(screen.getByText('เลือกว่าจะออกใบประกาศหรือไม่')).toBeInTheDocument();
        expect(sent('PATCH /api/admin/courses/99')).toHaveLength(0);
    });

    test('going live opens the checklist; confirming PATCHes the full course and opens its rounds', async () => {
        routeApi({ 'PATCH /api/admin/courses/99': (path, options) => ok({ course: { ...DRAFT, ...options.body, authoringStatus: 'active' } }) });
        renderWizard({ editId: '99', step: 2 });
        await screen.findByRole('heading', { name: 'การเผยแพร่' });
        await userEvent.click(screen.getByRole('radio', { name: 'เปิดใช้งาน' }));
        await userEvent.click(screen.getByRole('radio', { name: 'สาธารณะ' }));
        await userEvent.click(screen.getAllByRole('radio', { name: 'อัตโนมัติ' })[0]);
        await userEvent.click(screen.getByRole('radio', { name: 'ไม่ออก' }));
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        const dialog = await screen.findByRole('dialog', { name: 'เผยแพร่คอร์สนี้' });
        expect(within(dialog).getByText(/ยังไม่มีรอบเรียนที่เปิดรับ/)).toBeInTheDocument();
        expect(sent('PATCH /api/admin/courses/99')).toHaveLength(0);
        await userEvent.click(within(dialog).getByRole('button', { name: 'เผยแพร่คอร์ส' }));
        // After a save the wizard opens the course's rounds (4c).
        await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/admin-dashboard/learn/course/99/rounds'));
        const [patch] = sent('PATCH /api/admin/courses/99');
        expect(patch.body).toMatchObject({ status: 'active', visibility: 'public', approval: 'auto', certificate: 'none', description: 'รายละเอียด', instructorIds: [37] });
        expect(patch.body).not.toHaveProperty('saveDraft');
        expect(await screen.findByText('เผยแพร่คอร์สแล้ว')).toBeInTheDocument();
    });

    test('a server error on a step-1 field sends the author back to step 1', async () => {
        routeApi({ 'PATCH /api/admin/courses/99': () => fail(400, 'COURSE_CODE_EXISTS', 'courseCode') });
        renderWizard({ editId: '99', step: 2 });
        await screen.findByRole('heading', { name: 'การเผยแพร่' });
        await userEvent.click(screen.getByRole('radio', { name: 'ปิดใช้งาน' }));
        await userEvent.click(screen.getByRole('radio', { name: 'ซ่อน' }));
        await userEvent.click(screen.getAllByRole('radio', { name: 'อัตโนมัติ' })[0]);
        await userEvent.click(screen.getByRole('radio', { name: 'ไม่ออก' }));
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        expect(await screen.findByText('บันทึกไม่ได้ ต้องแก้ 1 ช่องในขั้นที่ 1')).toBeInTheDocument();
        await waitFor(() => expect(window.location.search).toBe('?edit=99&step=1'));
    });

    test('certificate templates: an instructor reads the list but the field is locked and never bound', async () => {
        routeApi();
        renderWizard({ editId: '99', step: 2, user: INSTRUCTOR });
        await screen.findByRole('heading', { name: 'การเผยแพร่' });
        await userEvent.click(screen.getByRole('radio', { name: 'ออก' }));
        expect(screen.getByText('อนุมัติใบประกาศ')).toBeInTheDocument();
        expect(screen.getByText('แม่แบบใบประกาศ')).toBeInTheDocument();
        expect(screen.getByRole('combobox', { name: 'แม่แบบใบประกาศ' })).toBeDisabled();
        expect(sent('GET /api/admin/certificate-templates')).toHaveLength(1);
        expect(sent('PUT /api/admin/courses/99/certificate-template')).toHaveLength(0);
    });

    test('prefixed exam errors and COURSE_NOT_DRAFT read in Thai', () => {
        const form = { preTest: { enabled: true }, postTest: { enabled: true } };
        expect(fieldErrorFromApi({ code: 'INVALID_PASS_MARK', field: 'preTest.passMark' }, form)).toEqual({ key: 'preTest.passMark', message: expect.any(String) });
        expect(fieldErrorFromApi({ code: 'INVALID_GRADE_BANDS', field: 'postTest.gradeBands' }, form)).toEqual({ key: 'postTest.gradeBands', message: expect.any(String) });
        expect(fieldErrorFromApi({ code: 'COURSE_NOT_DRAFT', field: 'saveDraft' }, form)).toBeNull();
    });

    test('an active course cannot be saved as a draft (that would unpublish it)', async () => {
        routeApi({ 'GET /api/admin/courses/99': () => ok({ course: { ...DRAFT, authoringStatus: 'active', authoringVisibility: 'public', authoringApproval: 'auto', authoringCertificate: 'none' } }) });
        renderWizard({ editId: '99', step: 2 });
        await screen.findByRole('heading', { name: 'การเผยแพร่' });
        expect(screen.getByRole('button', { name: 'บันทึกร่าง' })).toBeDisabled();
    });

    test('load errors: 403 explains own-only access and offers the way back', async () => {
        routeApi({ 'GET /api/admin/courses/99': () => fail(403, 'COURSE_FORBIDDEN') });
        renderWizard({ editId: '99', step: 1, user: INSTRUCTOR });
        expect(await screen.findByText('คุณแก้ไขได้เฉพาะคอร์สที่คุณสร้าง')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'กลับไปหน้ารายการคอร์ส' })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: 'ลองใหม่' })).not.toBeInTheDocument();
    });
});
