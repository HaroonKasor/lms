/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import BankList from './BankList';
import ExamSetBuilder, { availableFor } from './ExamSetBuilder';
import ExamSetList from './ExamSetList';
import ImportView from './ImportView';
import QuestionEditor from './QuestionEditor';
import { emptyQuestionForm, formFromQuestion, questionPayload, rulesPayload, splitCounts, validateQuestion, validateSet } from './model';

jest.setTimeout(20000);

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
let mockParams = new URLSearchParams();
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard/question-bank',
    useSearchParams: () => mockParams,
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };
const BASE = '/api/admin/question-bank';
const BANKS = [
    { id: 5, title: 'คลังความปลอดภัย', description: 'ข้อสอบพื้นฐาน', status: 'active', questionCount: 12, categoryCount: 2, updatedAt: '2026-11-01T00:00:00Z' },
    { id: 6, title: 'คลังการขาย', description: null, status: 'active', questionCount: 3, categoryCount: 1, updatedAt: '2026-11-02T00:00:00Z' },
];
const CATEGORIES = [
    { id: 11, name: 'อัคคีภัย', sortOrder: 1, questionCount: 10, byDifficulty: { easy: 4, medium: 4, hard: 2 } },
    { id: 12, name: 'ไฟฟ้า', sortOrder: 2, questionCount: 2, byDifficulty: { easy: 2, medium: 0, hard: 0 } },
];

const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status, message, code = `HTTP_${status}`, field = null, data = null) => Promise.resolve({ ok: false, status, data, error: { status, code, message, field } });

let calls;
function routeApi(handlers = {}) {
    calls = [];
    apiFetch.mockImplementation((path, options = {}) => {
        const key = `${options.method || 'GET'} ${path}`;
        calls.push({ key, body: options.body });
        for (const [pattern, handler] of Object.entries(handlers)) {
            if (new RegExp(`^${pattern}$`).test(key)) return handler(path, options);
        }
        if (key.startsWith(`GET ${BASE}/banks?status=active`)) {
            const needle = (new URLSearchParams(path.split('?')[1]).get('q') || '').toLowerCase();
            const items = needle ? BANKS.filter((b) => `${b.title} ${b.description || ''}`.toLowerCase().includes(needle)) : BANKS;
            return ok({ items, page: 1, pageSize: 20, total: items.length });
        }
        if (key === `GET ${BASE}/banks/5`) return ok({ bank: BANKS[0], categories: CATEGORIES });
        if (key === 'GET /api/admin/courses') return ok({ courses: [{ id: 9, title: 'ความปลอดภัยในที่ทำงาน' }] });
        return fail(404, 'Not found');
    });
}
const sent = (prefix) => calls.filter((c) => c.key.startsWith(prefix));
const wrap = (node) => render(<ToastProvider>{node}</ToastProvider>);
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

beforeEach(() => {
    jest.clearAllMocks();
    mockParams = new URLSearchParams();
    window.history.replaceState(null, '', '/admin-dashboard/question-bank');
    window.scrollTo = jest.fn();
    Element.prototype.scrollIntoView = jest.fn();
});

describe('question model', () => {
    test('validation mirrors the spec limits', () => {
        const form = emptyQuestionForm();
        const errors = validateQuestion(form);
        expect(Object.keys(errors).sort()).toEqual(['categoryId', 'correct', 'option.a', 'option.b', 'option.c', 'option.d', 'stem'].sort());
        const good = { ...form, categoryId: '11', stem: 'ข้อใดถูก', options: form.options.slice(0, 2).map((o, i) => ({ ...o, text: `ตัวเลือก ${i}` })), correct: ['b'] };
        expect(validateQuestion(good)).toEqual({});
        expect(validateQuestion({ ...good, points: '0.25' }).points).toBeTruthy();
        expect(validateQuestion({ ...good, mediaUrl: '//evil.example/x.png' }).mediaUrl).toBeTruthy();
        expect(validateQuestion({ ...good, mediaUrl: 'https://evil.example/x.png' }).mediaUrl).toBeTruthy();
        expect(validateQuestion({ ...good, exclusionGroup: 'ห้าม ซ้ำ' }).exclusionGroup).toBeTruthy();
        expect(validateQuestion({ ...good, type: 'fill_blank', accepted: '' }).accepted).toBeTruthy();
        expect(validateQuestion({ ...good, type: 'matching' }).pairs).toBeTruthy();
    });

    test('payloads per type, and matching round-trips with distractors', () => {
        const base = { ...emptyQuestionForm('11'), stem: ' โจทย์ ', tags: ['ไฟ'] };
        expect(questionPayload({ ...base, type: 'true_false', truth: 'false' })).toMatchObject({
            categoryId: 11,
            type: 'true_false',
            stem: 'โจทย์',
            options: null,
            answerKey: { correct: ['false'] },
            tags: ['ไฟ'],
            mediaUrl: null,
        });
        expect(questionPayload({ ...base, type: 'fill_blank', accepted: 'ก\n ข \nก\n' }).answerKey).toEqual({ accepted: ['ก', 'ข'] });
        const question = {
            id: 1,
            categoryId: 11,
            type: 'matching',
            difficulty: 'hard',
            stem: 'จับคู่',
            options: {
                left: [
                    { id: 'l1', text: 'น้ำ' },
                    { id: 'l2', text: 'ไฟ' },
                ],
                right: [
                    { id: 'r1', text: 'เปียก' },
                    { id: 'r2', text: 'ร้อน' },
                    { id: 'r3', text: 'เย็น' },
                ],
            },
            answerKey: { pairs: { l1: 'r1', l2: 'r2' } },
            points: 2,
        };
        const form = formFromQuestion(question);
        expect(form.distractors).toEqual([{ id: 'r3', text: 'เย็น' }]);
        const body = questionPayload(form);
        expect(body.options).toEqual(question.options);
        expect(body.answerKey).toEqual(question.answerKey);
    });

    test('difficulty split adds up to the total; set validation and payload', () => {
        expect(splitCounts(10, { easy: 30, medium: 50, hard: 20 })).toEqual({ easy: 3, medium: 5, hard: 2 });
        const s = splitCounts(7, { easy: 33, medium: 33, hard: 34 });
        expect(s.easy + s.medium + s.hard).toBe(7);
        const form = { courseId: '', title: '', passingScore: '101', timeLimitMin: '0', maxAttempts: '', rules: [{ bankId: '', count: '0' }], fixed: [] };
        expect(Object.keys(validateSet(form, { isNew: true })).sort()).toEqual(['courseId', 'passingScore', 'rule.0.bankId', 'rule.0.count', 'timeLimitMin', 'title'].sort());
        expect(validateSet({ ...form, rules: [] }, { isNew: false })).toEqual({ rules: expect.any(String) });
        expect(
            validateSet(
                {
                    ...form,
                    rules: [
                        { bankId: '5', count: '150' },
                        { bankId: '5', count: '60' },
                    ],
                },
                { isNew: false },
            ).total,
        ).toBeTruthy();
        expect(rulesPayload({ rules: [{ bankId: '5', categoryId: '', difficulty: 'easy', count: '3' }], fixed: [{ id: '8' }], shuffleQuestions: true, shuffleOptions: false, reviewMode: 'none' })).toEqual({
            fixedQuestionIds: [8],
            rules: [{ bankId: 5, categoryId: null, difficulty: 'easy', count: 3 }],
            shuffleQuestions: true,
            shuffleOptions: false,
            reviewMode: 'none',
        });
        expect(availableFor({ categoryId: '', difficulty: '' }, CATEGORIES)).toBe(12);
        expect(availableFor({ categoryId: '11', difficulty: 'hard' }, CATEGORIES)).toBe(2);
        expect(availableFor({ categoryId: '', difficulty: 'easy' }, CATEGORIES)).toBe(6);
        expect(availableFor({}, undefined)).toBeNull();
    });
});

describe('bank list', () => {
    test('loading, rows, then a search with no results and clearing it', async () => {
        routeApi();
        wrap(<BankList user={ADMIN} />);
        expect(document.querySelector('[aria-busy="true"]')).toBeTruthy();
        expect(await screen.findByText('คลังความปลอดภัย')).toBeInTheDocument();
        expect(screen.getByText(/จาก 2 /)).toBeInTheDocument();
        await userEvent.type(screen.getByRole('searchbox', { name: 'ค้นหาชื่อคลัง' }), 'ไม่มีแน่');
        expect(await screen.findByText('ไม่พบคลังที่ตรงกับ “ไม่มีแน่”')).toBeInTheDocument();
        expect(window.location.search).toContain('q=');
        expect(sent(`GET ${BASE}/banks`).some((c) => c.key.includes('q=') && c.key.includes('pageSize=20'))).toBe(true);
        await userEvent.click(screen.getAllByRole('button', { name: 'ล้างตัวกรอง' }).at(-1));
        expect(await screen.findByText('คลังการขาย')).toBeInTheDocument();
    });

    test('empty and error states; retry reloads', async () => {
        let first = true;
        routeApi({
            [`GET ${esc(BASE)}/banks\\?status=active.*`]: () => {
                if (first) {
                    first = false;
                    return fail(500, 'ระบบขัดข้อง', 'INTERNAL_ERROR');
                }
                return ok({ items: [], page: 1, pageSize: 20, total: 0 });
            },
        });
        wrap(<BankList user={ADMIN} />);
        expect(await screen.findByText('โหลดคลังข้อสอบไม่สำเร็จ')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        expect(await screen.findByText('ยังไม่มีคลังข้อสอบ')).toBeInTheDocument();
        expect(sent(`GET ${BASE}/banks`)).toHaveLength(2);
    });
});

describe('question editor', () => {
    test('blocks an invalid save, then POSTs the single-choice payload', async () => {
        routeApi({ [`POST ${esc(BASE)}/banks/5/questions`]: (_p, o) => ok({ question: { id: 77, ...o.body } }, 201) });
        wrap(<QuestionEditor user={ADMIN} bankId="5" questionId="new" />);
        await screen.findByRole('combobox', { name: /^หมวด/ });
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        expect(await screen.findByText(/บันทึกไม่ได้ ต้องแก้/)).toBeInTheDocument();
        expect(sent('POST')).toHaveLength(0);

        await userEvent.click(screen.getByRole('combobox', { name: /^หมวด/ }));
        await userEvent.click(await screen.findByRole('option', { name: 'อัคคีภัย' }));
        await userEvent.type(screen.getByRole('textbox', { name: /^โจทย์/ }), 'ถังดับเพลิงชนิดใดใช้กับไฟฟ้า');
        for (const [letter, text] of [
            ['A', 'น้ำ'],
            ['B', 'CO2'],
            ['C', 'โฟม'],
            ['D', 'ทราย'],
        ])
            await userEvent.type(screen.getByRole('textbox', { name: `ตัวเลือก ${letter}` }), text);
        await userEvent.click(screen.getByRole('checkbox', { name: 'ตัวเลือก B ถูก' }));
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        await waitFor(() => expect(sent('POST')).toHaveLength(1));
        const body = sent('POST')[0].body;
        expect(body).toMatchObject({ categoryId: 11, type: 'single_choice', stem: 'ถังดับเพลิงชนิดใดใช้กับไฟฟ้า', answerKey: { correct: ['b'] }, points: 1 });
        expect(body.options).toHaveLength(4);
        await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/admin-dashboard/question-bank?bank=5'));
    });

    test('a field error from the API lands on its field', async () => {
        routeApi({ [`POST ${esc(BASE)}/banks/5/questions`]: () => fail(400, 'ลิงก์รูปต้องเป็นลิงก์ในเว็บ', 'INVALID_MEDIA_URL', 'mediaUrl') });
        mockParams = new URLSearchParams('bank=5&question=new&cat=11');
        wrap(<QuestionEditor user={ADMIN} bankId="5" questionId="new" />);
        await screen.findByRole('combobox', { name: /^หมวด/ });
        await userEvent.click(screen.getByRole('combobox', { name: /^ประเภท/ }));
        await userEvent.click(await screen.findByRole('option', { name: 'ถูก/ผิด' }));
        await userEvent.type(screen.getByRole('textbox', { name: /^โจทย์/ }), 'ไฟฟ้าดับใช้ลิฟต์ได้');
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        expect(await screen.findAllByText('ลิงก์รูปต้องเป็นลิงก์ในเว็บ')).not.toHaveLength(0);
        expect(sent('POST')[0].body).toMatchObject({ type: 'true_false', answerKey: { correct: ['true'] }, categoryId: 11 });
    });
});

describe('import', () => {
    const REPORT = {
        dryRun: true,
        totals: { rows: 3, valid: 2, errors: 1, newCategories: 1 },
        rows: [
            { line: 2, status: 'READY', type: 'single_choice', category: 'อัคคีภัย', stem: 'ข้อหนึ่ง', messages: [] },
            { line: 3, status: 'READY', type: 'true_false', category: 'ใหม่', stem: 'ข้อสอง', messages: [] },
            { line: 4, status: 'ERROR', type: 'matching', category: 'อัคคีภัย', stem: 'ข้อสาม', messages: [{ code: 'INVALID_OPTIONS', message: 'ต้องมีคู่อย่างน้อย 2 คู่' }] },
        ],
        newCategories: ['ใหม่'],
    };
    const file = () => new File(['category,type\n'], 'questions.csv', { type: 'text/csv' });

    test('dry run shows the per-row report and blocks import while any row fails', async () => {
        routeApi({ [`POST ${esc(BASE)}/banks/5/import\\?dryRun=1`]: () => ok(REPORT) });
        wrap(<ImportView user={ADMIN} bankId="5" />);
        expect(screen.getByRole('button', { name: 'ตรวจไฟล์' })).toBeDisabled();
        await userEvent.upload(document.querySelector('input[type=file]'), file());
        await userEvent.click(screen.getByRole('button', { name: 'ตรวจไฟล์' }));
        expect(await screen.findByText('ต้องมีคู่อย่างน้อย 2 คู่')).toBeInTheDocument();
        expect(screen.getByText('มีปัญหา', { selector: 'span.text-body-sm' })).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'นำเข้า 2 ข้อ' })).toBeDisabled();
        expect(sent('POST')).toHaveLength(1);
    });

    test('a clean file imports after the confirm, all at once', async () => {
        const clean = { ...REPORT, totals: { rows: 2, valid: 2, errors: 0, newCategories: 1 }, rows: REPORT.rows.slice(0, 2) };
        routeApi({
            [`POST ${esc(BASE)}/banks/5/import\\?dryRun=1`]: () => ok(clean),
            [`POST ${esc(BASE)}/banks/5/import`]: () => ok({ dryRun: false, imported: 2, newCategories: ['ใหม่'] }),
        });
        wrap(<ImportView user={ADMIN} bankId="5" />);
        await userEvent.upload(document.querySelector('input[type=file]'), file());
        await userEvent.click(screen.getByRole('button', { name: 'ตรวจไฟล์' }));
        await userEvent.click(await screen.findByRole('button', { name: 'นำเข้า 2 ข้อ' }));
        const dialog = await screen.findByRole('dialog', { name: 'นำเข้าข้อสอบ 2 ข้อ' });
        expect(within(dialog).getByText('ใหม่')).toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('button', { name: 'นำเข้า 2 ข้อ' }));
        expect(await screen.findByRole('heading', { name: 'นำเข้าข้อสอบแล้ว 2 ข้อ' })).toBeInTheDocument();
        expect(sent(`POST ${BASE}/banks/5/import`).map((c) => c.key)).toEqual([`POST ${BASE}/banks/5/import?dryRun=1`, `POST ${BASE}/banks/5/import`]);
    });
});

describe('exam sets', () => {
    const SETS = [
        { id: 7, title: 'สอบปลายภาค', status: 'published', courseId: 9, courseTitle: 'ความปลอดภัยในที่ทำงาน', passingScore: 60, questionCount: 20 },
        { id: 8, title: 'สอบย่อย', status: 'draft', courseId: 10, courseTitle: 'การขาย', passingScore: 50, questionCount: 5 },
    ];

    test('list with a status filter kept in the URL', async () => {
        routeApi({ [`GET ${esc(BASE)}/exam-sets`]: () => ok({ items: SETS }) });
        wrap(<ExamSetList user={ADMIN} />);
        expect(await screen.findByText('สอบปลายภาค')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('combobox', { name: 'สถานะ' }));
        await userEvent.click(await screen.findByRole('option', { name: 'ฉบับร่าง' }));
        expect(screen.queryByText('สอบปลายภาค')).not.toBeInTheDocument();
        expect(screen.getByText('สอบย่อย')).toBeInTheDocument();
        expect(window.location.search).toBe('?tab=sets&status=draft');
    });

    test('split by difficulty makes three rules, and the new set is POSTed with them', async () => {
        routeApi({ [`POST ${esc(BASE)}/quizzes`]: (_p, o) => ok({ quiz: { id: 41, ...o.body } }, 201) });
        wrap(<ExamSetBuilder user={ADMIN} setId="new" />);
        await userEvent.click(await screen.findByRole('button', { name: 'แบ่งตามความยาก' }));
        const dialog = await screen.findByRole('dialog', { name: 'แบ่งตามความยาก' });
        await userEvent.clear(within(dialog).getByRole('textbox', { name: /จำนวนข้อทั้งหมด/ }));
        await userEvent.type(within(dialog).getByRole('textbox', { name: /จำนวนข้อทั้งหมด/ }), '6');
        await userEvent.click(within(dialog).getByRole('button', { name: 'สร้างกฎ' }));
        expect(await screen.findByText('กฎที่ 3')).toBeInTheDocument();
        expect(screen.getByText('รวม 6 ข้อต่อการสอบ')).toBeInTheDocument();

        await userEvent.click(screen.getByRole('combobox', { name: /^คอร์ส/ }));
        await userEvent.click(await screen.findByRole('option', { name: 'ความปลอดภัยในที่ทำงาน' }));
        await userEvent.type(screen.getByRole('textbox', { name: /^ชื่อชุด/ }), 'สอบปลายภาค');
        await userEvent.click(screen.getByRole('button', { name: 'สร้างชุดข้อสอบ' }));
        await waitFor(() => expect(sent('POST')).toHaveLength(1));
        expect(sent('POST')[0].body).toEqual({
            courseId: 9,
            title: 'สอบปลายภาค',
            passingScore: 60,
            status: 'draft',
            fixedQuestionIds: [],
            rules: [
                { bankId: 5, categoryId: null, difficulty: 'easy', count: 2 },
                { bankId: 5, categoryId: null, difficulty: 'medium', count: 3 },
                { bankId: 5, categoryId: null, difficulty: 'hard', count: 1 },
            ],
            shuffleQuestions: true,
            shuffleOptions: true,
            reviewMode: 'score',
        });
        await waitFor(() => expect(mockRouter.replace).toHaveBeenCalledWith('/admin-dashboard/question-bank?set=41'));
    });

    test('the split dialog names a level that lacks questions and makes no rules', async () => {
        routeApi();
        wrap(<ExamSetBuilder user={ADMIN} setId="new" />);
        await userEvent.click(await screen.findByRole('button', { name: 'แบ่งตามความยาก' }));
        const dialog = await screen.findByRole('dialog', { name: 'แบ่งตามความยาก' });
        await waitFor(() => expect(sent(`GET ${BASE}/banks/5`)).toHaveLength(1));
        // The default 20 → easy 6, medium 10, hard 4; the bank has only 4 medium questions.
        await userEvent.click(within(dialog).getByRole('button', { name: 'สร้างกฎ' }));
        expect(await within(dialog).findByText('ข้อระดับกลางต้องใช้ 10 ข้อ แต่มี 4 ข้อ')).toBeInTheDocument();
        expect(screen.queryByText('กฎที่ 1')).not.toBeInTheDocument();
    });

    test('a rule asking for more than the bank holds is stopped before the API', async () => {
        routeApi({
            [`GET ${esc(BASE)}/quizzes/7`]: () =>
                ok({
                    quiz: {
                        id: 7,
                        courseId: 9,
                        title: 'สอบปลายภาค',
                        passingScore: 60,
                        status: 'published',
                        shuffleQuestions: true,
                        shuffleOptions: true,
                        reviewMode: 'score',
                        fixedQuestionIds: [],
                        rules: [{ bankId: 5, categoryId: 12, difficulty: null, count: 2, available: 2 }],
                        questionCount: 2,
                        locked: false,
                    },
                }),
        });
        wrap(<ExamSetBuilder user={ADMIN} setId="7" />);
        const count = await screen.findByRole('textbox', { name: /^จำนวนข้อ/ });
        expect(await screen.findByText('มี 2 ข้อ')).toBeInTheDocument();
        await userEvent.clear(count);
        await userEvent.type(count, '5');
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        expect(await screen.findAllByText('มีข้อสอบไม่พอ (มี 2 ข้อ)')).not.toHaveLength(0);
        expect(sent('PUT')).toHaveLength(0);
    });

    test('a locked set reads only', async () => {
        routeApi({
            [`GET ${esc(BASE)}/quizzes/7`]: () =>
                ok({
                    quiz: {
                        id: 7,
                        courseId: 9,
                        title: 'สอบปลายภาค',
                        passingScore: 60,
                        status: 'published',
                        shuffleQuestions: true,
                        shuffleOptions: true,
                        reviewMode: 'score',
                        fixedQuestionIds: [],
                        rules: [{ bankId: 5, categoryId: null, difficulty: null, count: 2, available: 12 }],
                        questionCount: 2,
                        locked: true,
                    },
                }),
        });
        wrap(<ExamSetBuilder user={ADMIN} setId="7" />);
        expect(await screen.findByText('มีผู้เริ่มสอบชุดนี้แล้ว จึงแก้กฎการสุ่มไม่ได้')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: 'บันทึก' })).toBeDisabled();
        expect(screen.queryByRole('button', { name: 'เพิ่มกฎ' })).not.toBeInTheDocument();
        expect(screen.getByRole('textbox', { name: /^จำนวนข้อ/ })).toBeDisabled();
    });
});
