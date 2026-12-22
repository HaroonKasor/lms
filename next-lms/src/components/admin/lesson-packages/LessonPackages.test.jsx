/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import PackageList from './PackageList';
import PackageEditor from './PackageEditor';
import { applySavedIds, groupChecks, localChecks, newPage, pageFromApi, pageToApi, questionIdsByKey, quizBlock, quizKeys, textBlock, imageBlock, validatePages } from './blocks';
import { usageCourses } from './UsageBlocked';
import { lp } from './strings';

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard/builder',
    useSearchParams: () => new URLSearchParams(),
}));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };
const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status, code, message = 'x', data = null) => Promise.resolve({ ok: false, status, data, error: { status, code, message, field: null } });
const REF = '0f3c2b1a-1111-4222-8333-444455556666.png';

const PKG = {
    id: 16,
    courseId: 365,
    title: 'แพ็กเกจ QA',
    status: 'draft',
    version: 1,
    pages: [
        { id: 62, orderNo: 1, type: 'content', markdown: `# ยินดีต้อนรับ &amp; เริ่ม\n\n## หัวข้อย่อย\n\nบรรทัดหนึ่ง\nบรรทัดสอง\n\n- ข้อ ก\n- ข้อ ข\n\n![ภาพ](/api/lesson-packages/16/images/${REF})`, imageRefs: [REF], questions: [] },
        { id: 63, orderNo: 2, type: 'quiz', markdown: '# ทดสอบ', imageRefs: [], questions: [{ id: 9, type: 'single', question: 'ข้อใดถูก', options: ['ก', 'ข'], correctAnswers: ['ก'], feedback: 'เพราะ ก' }] },
    ],
};

function routeApi(handlers = {}) {
    apiFetch.mockImplementation((path, options = {}) => {
        const key = `${options.method || 'GET'} ${path.split('?')[0]}`;
        for (const [pattern, handler] of Object.entries(handlers)) if (new RegExp(`^${pattern}$`).test(key)) return handler(path, options);
        if (key === 'GET /api/admin/lesson-packages') return ok({ packages: [{ id: 16, courseId: 365, title: 'แพ็กเกจ QA', status: 'draft', version: 1, pageCount: 2 }] });
        if (key === 'GET /api/admin/lesson-packages/16') return ok({ package: PKG });
        if (key === 'GET /api/admin/courses') return ok({ courses: [{ id: 365, title: 'คอร์ส QA' }] });
        return fail(404, 'NOT_FOUND');
    });
}
const calls = (method, re) => apiFetch.mock.calls.filter(([path, o = {}]) => (o.method || 'GET') === method && re.test(path));
const wrap = (node) => render(<ToastProvider>{node}</ToastProvider>);

beforeEach(() => jest.clearAllMocks());

describe('blocks ⇄ API pages', () => {
    test('round trip keeps title, heading, paragraph, list, image and quiz', () => {
        const page = pageFromApi(PKG.pages[0], 16);
        expect(page.title).toBe('ยินดีต้อนรับ & เริ่ม');
        expect(page.blocks.map((b) => `${b.kind}:${b.style || ''}`)).toEqual(['text:heading', 'text:paragraph', 'text:list', 'image:']);
        expect(page.blocks[3]).toMatchObject({ ref: REF, caption: 'ภาพ' });
        const body = pageToApi(page, 16);
        expect(body.type).toBe('content');
        expect(body.imageRefs).toEqual([REF]);
        expect(body.markdown).toBe(`# ยินดีต้อนรับ & เริ่ม\n\n## หัวข้อย่อย\n\nบรรทัดหนึ่ง\nบรรทัดสอง\n\n- ข้อ ก\n- ข้อ ข\n\n![ภาพ](/api/lesson-packages/16/images/${REF})`);
        const quiz = pageToApi(pageFromApi(PKG.pages[1], 16), 16);
        // The existing question goes back with its id (kept in place by the PATCH).
        expect(quiz).toEqual({ type: 'quiz', markdown: '# ทดสอบ', imageRefs: [], questions: [{ id: 9, type: 'single', question: 'ข้อใดถูก', options: ['ก', 'ข'], correctAnswers: ['ก'], feedback: 'เพราะ ก' }] });
    });

    test('an image from another package or a remote URL is not an image block', () => {
        const page = pageFromApi({ markdown: `# x\n\n![a](/api/lesson-packages/99/images/${REF})\n\n![b](https://evil.example/x.png)` }, 16);
        expect(page.blocks.every((b) => b.kind === 'text')).toBe(true);
    });

    test('validation: page name, question, options, correct answers', () => {
        const page = newPage('');
        const q = quizBlock('single');
        page.blocks.push(q, textBlock('paragraph', 'x'), imageBlock());
        const errors = validatePages([page], lp);
        expect(errors[page.key]).toBe(lp.pageNameRequired);
        expect(errors[q.key]).toBe(lp.questionRequired);
        q.question = 'คำถาม';
        q.options[0].text = 'ก';
        q.options[1].text = 'ก';
        expect(validatePages([page], lp)[q.key]).toBe(lp.quizNeedsOptions);
        q.options[1].text = 'ข';
        expect(validatePages([page], lp)[q.key]).toBe(lp.quizNeedsCorrect);
        q.correct = [q.options[0].key, q.options[1].key];
        expect(validatePages([page], lp)[q.key]).toBe(lp.quizOneCorrect);
    });

    test('checklist groups the server keys', () => {
        expect(groupChecks([{ key: 'has_pages', valid: true }, { key: 'page_1_content', valid: true }, { key: 'page_2_quiz', valid: false }])).toEqual([
            { key: 'has_pages', valid: true },
            { key: 'content', valid: true },
            { key: 'quiz', valid: false },
        ]);
        expect(groupChecks(localChecks([]))[0]).toEqual({ key: 'has_pages', valid: false });
    });
});

describe('question ids (Phase 6 gap 5)', () => {
    test('existing questions keep their id, new and duplicated ones have none; returned ids apply by block key', () => {
        const page = pageFromApi(PKG.pages[1], 16);
        const fresh = quizBlock('single');
        Object.assign(fresh, { question: 'ใหม่', options: [{ key: 'o1', text: 'x' }, { key: 'o2', text: 'y' }], correct: ['o1'] });
        page.blocks.push(fresh);
        expect(pageToApi(page, 16).questions.map((q) => q.id)).toEqual([9, undefined]);
        expect('id' in pageToApi(page, 16).questions[1]).toBe(false);
        const ids = questionIdsByKey(quizKeys(page), [9, 41]);
        const saved = applySavedIds(page, { id: 63, qids: ids });
        expect(pageToApi(saved, 16).questions.map((q) => q.id)).toEqual([9, 41]);
        // A count mismatch (stale response) labels nothing.
        expect(questionIdsByKey(quizKeys(page), [9])).toEqual({});
        expect(questionIdsByKey(quizKeys(page), [9, 'x'])).toEqual({});
    });
});

describe('P3.5 usage', () => {
    test('groups usage rows per course; unpublish counts active sections only', () => {
        const usage = [
            { courseId: 46, courseTitle: 'ความปลอดภัย 101', sectionId: 1, sectionTitle: 'บทที่ 1', active: true },
            { courseId: 46, courseTitle: 'ความปลอดภัย 101', sectionId: 2, sectionTitle: 'บทที่ 2', active: false },
            { courseId: 47, courseTitle: 'ปฐมนิเทศ', sectionId: 3, sectionTitle: 'บทนำ', active: false },
            { courseId: 'x' },
        ];
        expect(usageCourses(usage)).toEqual([
            { courseId: 46, courseTitle: 'ความปลอดภัย 101', sections: ['บทที่ 1', 'บทที่ 2'] },
            { courseId: 47, courseTitle: 'ปฐมนิเทศ', sections: ['บทนำ'] },
        ]);
        expect(usageCourses(usage, { activeOnly: true }).map((c) => c.courseId)).toEqual([46]);
    });
});

const USAGE = [
    { courseId: 46, courseTitle: 'ความปลอดภัย 101', sectionId: 460, sectionTitle: 'แพ็กเกจบทที่ 2', active: true },
    { courseId: 47, courseTitle: 'ปฐมนิเทศพนักงานใหม่', sectionId: 470, sectionTitle: 'บทนำ', active: false },
];
const ROW = { id: 16, courseId: 365, title: 'แพ็กเกจ QA', status: 'draft', version: 1, pageCount: 2, updatedAt: '2026-11-14T02:12:00Z', publishedAt: null, editedAfterPublish: false, usageCount: 0 };
const listWith = (row) => ({ 'GET /api/admin/lesson-packages': () => ok({ packages: [{ ...ROW, ...row }] }) });
const conflict = (code, message, extra) => Promise.resolve({ ok: false, status: 409, data: { error: { code, message, ...extra } }, error: { status: 409, code, message, field: null } });

describe('list', () => {
    test('shows แก้ไขล่าสุด and the แก้ไขหลังเผยแพร่ pill; a published row cannot be deleted (unpublish first)', async () => {
        routeApi(listWith({ status: 'published', editedAfterPublish: true, publishedAt: '2026-11-13T02:00:00Z' }));
        wrap(<PackageList user={ADMIN} />);
        expect(await screen.findByText(lp.statusEdited)).toBeInTheDocument();
        expect(screen.getByRole('columnheader', { name: lp.colUpdated })).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'ตัวเลือกของ แพ็กเกจ QA' }));
        const del = await screen.findByRole('menuitem', { name: new RegExp(lp.menuDelete) });
        expect(del).toHaveAttribute('aria-disabled', 'true');
        expect(del).toHaveTextContent(lp.unpublishFirst);
        expect(screen.getByRole('menuitem', { name: new RegExp(`^${lp.menuUnpublish}`) })).not.toHaveAttribute('aria-disabled', 'true');
    });

    test('P3.5: a package that sections use opens the blocked dialog with its courses, without a DELETE', async () => {
        routeApi({ ...listWith({ usageCount: 2 }), 'GET /api/admin/lesson-packages/16': () => ok({ package: { ...PKG, usage: USAGE } }) });
        wrap(<PackageList user={ADMIN} />);
        await screen.findByText('แพ็กเกจ QA');
        await userEvent.click(screen.getByRole('button', { name: 'ตัวเลือกของ แพ็กเกจ QA' }));
        await userEvent.click(await screen.findByRole('menuitem', { name: new RegExp(lp.menuDelete) }));
        const dialog = await screen.findByRole('dialog', { name: lp.blockedTitle(2) });
        expect(within(dialog).getByText('ความปลอดภัย 101')).toBeInTheDocument();
        expect(within(dialog).getByText('ปฐมนิเทศพนักงานใหม่')).toBeInTheDocument();
        expect(within(dialog).getByText(lp.blockedWarning(2))).toBeInTheDocument();
        expect(within(dialog).getAllByRole('button', { name: lp.close }).length).toBeGreaterThan(0);
        expect(calls('DELETE', /lesson-packages\/16$/)).toHaveLength(0);
    });

    test('P3.5 on a 409 PACKAGE_IN_USE race; 409 PACKAGE_PUBLISHED shows the server message', async () => {
        routeApi({ 'DELETE /api/admin/lesson-packages/16': () => conflict('PACKAGE_IN_USE', 'บทเรียนนี้ถูกใช้ในหลักสูตรอยู่', { usage: USAGE.slice(0, 1) }) });
        wrap(<PackageList user={ADMIN} />);
        await screen.findByText('แพ็กเกจ QA');
        await userEvent.click(screen.getByRole('button', { name: 'ตัวเลือกของ แพ็กเกจ QA' }));
        await userEvent.click(await screen.findByRole('menuitem', { name: new RegExp(lp.menuDelete) }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: lp.deleteConfirm }));
        expect(await screen.findByRole('dialog', { name: lp.blockedTitle(1) })).toBeInTheDocument();

        apiFetch.mockClear();
        routeApi({ 'DELETE /api/admin/lesson-packages/16': () => conflict('PACKAGE_PUBLISHED', 'ยกเลิกการเผยแพร่ก่อนจึงจะลบได้') });
        await userEvent.click(screen.getAllByRole('button', { name: lp.close })[0]);
        await userEvent.click(screen.getByRole('button', { name: 'ตัวเลือกของ แพ็กเกจ QA' }));
        await userEvent.click(await screen.findByRole('menuitem', { name: new RegExp(lp.menuDelete) }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: lp.deleteConfirm }));
        expect(await screen.findByText('ยกเลิกการเผยแพร่ก่อนจึงจะลบได้')).toBeInTheDocument();
    });

    test('ยกเลิกการเผยแพร่ asks, POSTs …/unpublish; 409 PACKAGE_IN_USE shows the active courses', async () => {
        routeApi({ ...listWith({ status: 'published', usageCount: 2 }), 'POST /api/admin/lesson-packages/16/unpublish': () => conflict('PACKAGE_IN_USE', 'ใช้อยู่', { usage: USAGE.slice(0, 1) }) });
        wrap(<PackageList user={ADMIN} />);
        await screen.findByText('แพ็กเกจ QA');
        await userEvent.click(screen.getByRole('button', { name: 'ตัวเลือกของ แพ็กเกจ QA' }));
        await userEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`^${lp.menuUnpublish}`) }));
        const confirm = await screen.findByRole('dialog', { name: lp.unpublishTitle('แพ็กเกจ QA') });
        expect(within(confirm).getByText(lp.unpublishWarning)).toBeInTheDocument();
        await userEvent.click(within(confirm).getByRole('button', { name: lp.unpublishConfirm }));
        await waitFor(() => expect(calls('POST', /16\/unpublish$/)).toHaveLength(1));
        const blocked = await screen.findByRole('dialog', { name: lp.unpublishBlockedTitle(1) });
        expect(within(blocked).getByText('ความปลอดภัย 101')).toBeInTheDocument();
        expect(within(blocked).getByText(lp.unpublishBlockedWarning(1))).toBeInTheDocument();
    });

    test('a successful unpublish says so and reloads the list', async () => {
        routeApi({ ...listWith({ status: 'published' }), 'POST /api/admin/lesson-packages/16/unpublish': () => ok({ package: { id: 16, status: 'draft' } }) });
        wrap(<PackageList user={ADMIN} />);
        await screen.findByText('แพ็กเกจ QA');
        await userEvent.click(screen.getByRole('button', { name: 'ตัวเลือกของ แพ็กเกจ QA' }));
        await userEvent.click(await screen.findByRole('menuitem', { name: new RegExp(`^${lp.menuUnpublish}`) }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: lp.unpublishConfirm }));
        expect(await screen.findByText(lp.unpublished)).toBeInTheDocument();
        await waitFor(() => expect(calls('GET', /\/api\/admin\/lesson-packages$/).length).toBeGreaterThan(1));
    });

    test('row, course name, and delete confirmation that names the page count', async () => {
        routeApi({ 'DELETE /api/admin/lesson-packages/16': () => Promise.resolve({ ok: true, status: 204, data: null }) });
        wrap(<PackageList user={ADMIN} />);
        expect(await screen.findByText('แพ็กเกจ QA')).toBeInTheDocument();
        expect((await screen.findAllByText('คอร์ส QA')).length).toBeGreaterThan(0);
        await userEvent.click(screen.getByRole('button', { name: 'ตัวเลือกของ แพ็กเกจ QA' }));
        await userEvent.click(await screen.findByRole('menuitem', { name: lp.menuDelete }));
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByText(lp.deleteWarning)).toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('button', { name: lp.deleteConfirm }));
        await waitFor(() => expect(calls('DELETE', /lesson-packages\/16$/)).toHaveLength(1));
    });

    test('error state with retry', async () => {
        routeApi({ 'GET /api/admin/lesson-packages': () => fail(500, 'INTERNAL_ERROR') });
        wrap(<PackageList user={ADMIN} />);
        expect(await screen.findByRole('button', { name: 'ลองใหม่' })).toBeInTheDocument();
    });
});

describe('editor', () => {
    test('a published package with draft edits says so in the header and offers เผยแพร่การแก้ไข and ยกเลิกการเผยแพร่', async () => {
        routeApi({ 'GET /api/admin/lesson-packages/16': () => ok({ package: { ...PKG, status: 'published', editedAfterPublish: true, usage: USAGE } }) });
        wrap(<PackageEditor user={ADMIN} editId="16" />);
        expect(await screen.findByText(lp.editedAfterPublish)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: lp.republish })).toBeInTheDocument();
        // An active section uses it → P3.5 straight away, no request.
        await userEvent.click(screen.getByRole('button', { name: lp.menuUnpublish }));
        expect(await screen.findByRole('dialog', { name: lp.unpublishBlockedTitle(1) })).toBeInTheDocument();
        expect(calls('POST', /unpublish$/)).toHaveLength(0);
    });

    test('unpublish from the editor turns the header back to ฉบับร่าง', async () => {
        routeApi({
            'GET /api/admin/lesson-packages/16': () => ok({ package: { ...PKG, status: 'published', editedAfterPublish: false, usage: [] } }),
            'POST /api/admin/lesson-packages/16/unpublish': () => ok({ package: { id: 16, status: 'draft' } }),
        });
        wrap(<PackageEditor user={ADMIN} editId="16" />);
        expect(await screen.findByText(lp.statusPublished)).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: lp.menuUnpublish }));
        await userEvent.click(within(await screen.findByRole('dialog')).getByRole('button', { name: lp.unpublishConfirm }));
        expect(await screen.findByText(lp.statusDraft)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: lp.menuUnpublish })).not.toBeInTheDocument();
    });

    test('saving a published package marks it แก้ไขหลังเผยแพร่', async () => {
        routeApi({
            'GET /api/admin/lesson-packages/16': () => ok({ package: { ...PKG, status: 'published', editedAfterPublish: false, usage: [] } }),
            'PATCH /api/admin/lesson-packages/16/pages/62': () => ok({ page: { id: 62, orderNo: 1, type: 'content', questionIds: [] } }),
        });
        wrap(<PackageEditor user={ADMIN} editId="16" />);
        await screen.findByText(lp.statusPublished);
        await userEvent.type(screen.getAllByLabelText(/^ชื่อหน้า/).find((el) => el.tagName === 'INPUT'), '!');
        await userEvent.click(screen.getByRole('button', { name: lp.saveDraft }));
        expect(await screen.findByText(lp.editedAfterPublish)).toBeInTheDocument();
        expect(screen.getByRole('button', { name: lp.republish })).toBeInTheDocument();
    });

    test('page PATCH sends existing question ids, new ones without; the returned ids go out on the next save', async () => {
        routeApi({ 'PATCH /api/admin/lesson-packages/16/pages/63': () => ok({ page: { id: 63, orderNo: 2, type: 'quiz', questionIds: [9, 41] } }) });
        wrap(<PackageEditor user={ADMIN} editId="16" />);
        await userEvent.click(await screen.findByRole('button', { name: /ทดสอบ/ }));
        await userEvent.click(screen.getByRole('button', { name: lp.selectBlock(1) }));
        await userEvent.click(screen.getAllByRole('button', { name: lp.duplicateBlock })[0]);
        await userEvent.click(screen.getByRole('button', { name: lp.saveDraft }));
        await waitFor(() => expect(calls('PATCH', /pages\/63$/)).toHaveLength(1));
        const first = calls('PATCH', /pages\/63$/)[0][1].body.questions;
        expect(first).toHaveLength(2);
        expect(first[0].id).toBe(9);
        expect('id' in first[1]).toBe(false);
        await waitFor(() => expect(screen.getAllByText(lp.savedState).length).toBeGreaterThan(0));
        // Edit again: both questions now carry their ids, so learners' answers stay attached.
        await userEvent.type(screen.getAllByLabelText(/^ชื่อหน้า/).find((el) => el.tagName === 'TEXTAREA'), '!');
        await userEvent.click(screen.getByRole('button', { name: lp.saveDraft }));
        await waitFor(() => expect(calls('PATCH', /pages\/63$/)).toHaveLength(2));
        expect(calls('PATCH', /pages\/63$/)[1][1].body.questions.map((q) => q.id)).toEqual([9, 41]);
    });

    test('a new page with a question: the POST has no question ids, so they are read back before the next PATCH', async () => {
        const created = { id: 70, orderNo: 3, type: 'quiz', markdown: '# หน้าใหม่', imageRefs: [], questions: [{ id: 21, type: 'single', question: 'ถามใหม่', options: ['ก', 'ข'], correctAnswers: ['ก'], feedback: null }] };
        let posted = false;
        routeApi({
            'POST /api/admin/lesson-packages/16/pages': () => {
                posted = true;
                return ok({ page: { id: 70, orderNo: 3, type: 'quiz' } }, 201);
            },
            'GET /api/admin/lesson-packages/16': () => ok({ package: posted ? { ...PKG, pages: [...PKG.pages, created] } : PKG }),
            'PATCH /api/admin/lesson-packages/16/pages/70': () => ok({ page: { id: 70, orderNo: 3, type: 'quiz', questionIds: [21] } }),
        });
        wrap(<PackageEditor user={ADMIN} editId="16" />);
        await userEvent.click((await screen.findAllByRole('button', { name: lp.addPage }))[0]);
        await userEvent.click((await screen.findAllByRole('button', { name: new RegExp(lp.addBlock) }))[0]);
        await userEvent.click(await screen.findByRole('menuitem', { name: new RegExp(lp.blockQuiz) }));
        await userEvent.type(screen.getByRole('textbox', { name: new RegExp(`^${lp.question}`) }), 'ถามใหม่');
        await userEvent.type(screen.getByRole('textbox', { name: lp.option(1) }), 'ก');
        await userEvent.type(screen.getByRole('textbox', { name: lp.option(2) }), 'ข');
        await userEvent.click(screen.getByRole('checkbox', { name: lp.markCorrect(1) }));
        await userEvent.click(screen.getByRole('button', { name: lp.saveDraft }));
        await waitFor(() => expect(calls('POST', /16\/pages$/)).toHaveLength(1));
        expect(calls('POST', /16\/pages$/)[0][1].body.questions[0]).not.toHaveProperty('id');
        await waitFor(() => expect(calls('GET', /lesson-packages\/16$/).length).toBe(2));
        await waitFor(() => expect(screen.getAllByText(lp.savedState).length).toBeGreaterThan(0));
        await userEvent.type(screen.getAllByLabelText(/^ชื่อหน้า/).find((el) => el.tagName === 'TEXTAREA'), '!');
        await userEvent.click(screen.getByRole('button', { name: lp.saveDraft }));
        await waitFor(() => expect(calls('PATCH', /pages\/70$/)).toHaveLength(1));
        expect(calls('PATCH', /pages\/70$/)[0][1].body.questions.map((q) => q.id)).toEqual([21]);
    });

    test('loads pages, edits a page name, saves only that page with PATCH', async () => {
        routeApi({ 'PATCH /api/admin/lesson-packages/16/pages/62': () => ok({ page: { id: 62, orderNo: 1, type: 'content' } }) });
        wrap(<PackageEditor user={ADMIN} editId="16" />);
        expect(await screen.findByRole('button', { name: /ทดสอบ/ })).toBeInTheDocument();
        expect(screen.getByText(lp.savedState)).toBeInTheDocument();
        await userEvent.type(screen.getAllByLabelText(/^ชื่อหน้า/).find((el) => el.tagName === 'INPUT'), '!');
        expect(screen.getByText(lp.unsaved)).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: lp.saveDraft }));
        await waitFor(() => expect(calls('PATCH', /pages\/62$/)).toHaveLength(1));
        expect(calls('PATCH', /pages\/63$/)).toHaveLength(0);
        expect(calls('PATCH', /pages\/62$/)[0][1].body.markdown.startsWith('# ยินดีต้อนรับ & เริ่ม!')).toBe(true);
    });

    test('publish shows the server checklist on 422 and stays open', async () => {
        routeApi({
            'POST /api/admin/lesson-packages/16/publish': () => fail(422, 'PUBLISH_VALIDATION_FAILED', 'บทเรียนยังไม่พร้อมเผยแพร่', { error: { checklist: [{ key: 'has_pages', valid: true }, { key: 'page_62_content', valid: true }, { key: 'page_63_quiz', valid: false }] } }),
        });
        wrap(<PackageEditor user={ADMIN} editId="16" />);
        await userEvent.click(await screen.findByRole('button', { name: lp.publish }));
        const dialog = await screen.findByRole('dialog');
        await userEvent.click(within(dialog).getByRole('button', { name: lp.publishConfirm }));
        await waitFor(() => expect(within(dialog).getByText(lp.checkFail)).toBeInTheDocument());
        expect(mockRouter.push).not.toHaveBeenCalled();
    });

    test('a foreign package (403 LESSON_PACKAGE_FORBIDDEN) shows not found with a way back and no retry', async () => {
        routeApi({ 'GET /api/admin/lesson-packages/16': () => fail(403, 'LESSON_PACKAGE_FORBIDDEN', 'ไม่มีสิทธิ์') });
        wrap(<PackageEditor user={ADMIN} editId="16" />);
        expect(await screen.findByText(lp.notFound)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: lp.backToList })).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: lp.retry })).not.toBeInTheDocument();
    });

    test('video is listed in the add-block menu but disabled with the reason', async () => {
        routeApi();
        wrap(<PackageEditor user={ADMIN} editId="16" />);
        await userEvent.click((await screen.findAllByRole('button', { name: new RegExp(lp.addBlock) }))[0]);
        const video = await screen.findByRole('menuitem', { name: new RegExp(lp.blockVideo) });
        expect(video).toHaveAttribute('aria-disabled', 'true');
        expect(video).toHaveTextContent(lp.videoUnsupported);
    });
});
