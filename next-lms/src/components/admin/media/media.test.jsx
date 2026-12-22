/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import MediaListView from './library/MediaListView';
import MediaForm from './library/MediaForm';
import TranscriptEditor from './transcripts/TranscriptEditor';
import MediaCourseForm from './courses/MediaCourseForm';
import MediaCategoriesAdmin from './categories/MediaCategoriesAdmin';

const mockRouter = { push: jest.fn(), replace: jest.fn(), refresh: jest.fn() };
let mockParams = new URLSearchParams();
jest.mock('next/navigation', () => ({
    useRouter: () => mockRouter,
    usePathname: () => '/admin-dashboard/media',
    useSearchParams: () => mockParams,
}));
jest.mock('@/lib/client/apiFetch', () => ({
    apiFetch: jest.fn(),
    normaliseError: jest.requireActual('@/lib/client/apiFetch').normaliseError,
}));

const ADMIN = { id: 36, username: 'demo-admin', fullName: 'ผู้ดูแล สาธิต', role: 'admin' };
const INSTRUCTOR = { id: 37, username: 'demo-instructor', fullName: 'อาจารย์ สาธิต', role: 'instructor' };

const ITEM = (over = {}) => ({
    id: 6,
    title: 'สื่อสารในที่ทำงาน',
    type: 'YOUTUBE',
    youtubeId: 'M7lc1UVf-VE',
    tags: ['การสื่อสาร', 'HR', 'ใหม่'],
    active: true,
    durationSec: 522,
    availableFrom: null,
    availableUntil: null,
    categoryId: 6,
    transcript: { id: 6, status: 'DONE' },
    ...over,
});

const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const fail = (status, code, message = 'x', data = null) => Promise.resolve({ ok: false, status, data, error: { status, code, message, field: null } });

let calls;
function routeApi(handlers = {}) {
    calls = [];
    apiFetch.mockImplementation((path, options = {}) => {
        const method = options.method || 'GET';
        const key = `${method} ${path}`;
        calls.push({ key, body: options.body });
        for (const [pattern, handler] of Object.entries(handlers)) {
            if (new RegExp(`^${pattern}$`).test(key)) return handler(path, options);
        }
        if (key === 'GET /api/admin/media/courses') return ok([]);
        if (key === 'GET /api/admin/media/categories') return ok([{ id: 6, name: 'สื่อการนำเสนอ', sortOrder: 0 }]);
        if (key === 'GET /api/admin/courses') return ok({ courses: [] });
        return fail(404, 'NOT_FOUND');
    });
}
const sent = (prefix) => calls.filter((c) => c.key.startsWith(prefix));
const wrap = (ui) => render(<ToastProvider>{ui}</ToastProvider>);

// Typing Thai with userEvent is slow when the whole suite runs in parallel.
jest.setTimeout(20000);

beforeAll(() => {
    Element.prototype.scrollIntoView = jest.fn();
});

beforeEach(() => {
    jest.clearAllMocks();
    mockParams = new URLSearchParams();
    window.history.replaceState(null, '', '/admin-dashboard/media');
});

describe('media list states', () => {
    test('loading keeps the header, then rows with type, transcript and usage', async () => {
        let release;
        routeApi({
            'GET /api/admin/media/items\\?page=1': () => new Promise((resolve) => (release = resolve)),
            'GET /api/admin/media/courses': () => ok([{ id: 6, title: 'การนำเสนออย่างมั่นใจ' }]),
            'GET /api/admin/media/courses/6': () => ok({ id: 6, items: [{ mediaItemId: 6 }] }),
        });
        wrap(<MediaListView user={ADMIN} />);
        expect(screen.getByRole('columnheader', { name: 'ชื่อสื่อ' })).toBeInTheDocument();
        expect(screen.queryByText('สื่อสารในที่ทำงาน')).not.toBeInTheDocument();
        await act(async () => release({ ok: true, status: 200, data: { items: [ITEM()], total: 1, page: 1, pageSize: 20 } }));
        const row = (await screen.findByText('สื่อสารในที่ทำงาน')).closest('tr');
        expect(within(row).getByText('YouTube')).toBeInTheDocument();
        expect(within(row).getByText('เสร็จ')).toBeInTheDocument();
        expect(within(row).getByText('+1')).toBeInTheDocument();
        await waitFor(() => expect(within(row).getByText('1 คอร์ส')).toBeInTheDocument());
        expect(screen.getByText(/จาก 1 /)).toBeInTheDocument(); // the total sits in the footer with the pager
    });

    test('empty, no results and error are distinct', async () => {
        routeApi({ 'GET /api/admin/media/items\\?page=1': () => ok({ items: [], total: 0, page: 1, pageSize: 20 }) });
        const { unmount } = wrap(<MediaListView user={ADMIN} />);
        expect(await screen.findByText('ยังไม่มีสื่อ')).toBeInTheDocument();
        unmount();

        mockParams = new URLSearchParams('q=zzz');
        routeApi({ 'GET /api/admin/media/items\\?page=1&q=zzz': () => ok({ items: [], total: 0, page: 1, pageSize: 20 }) });
        const second = wrap(<MediaListView user={ADMIN} />);
        expect(await screen.findByText('ไม่พบสื่อที่ตรงกับ “zzz”')).toBeInTheDocument();
        second.unmount();

        mockParams = new URLSearchParams();
        let attempt = 0;
        routeApi({
            'GET /api/admin/media/items\\?page=1': () => {
                attempt += 1;
                return attempt === 1 ? fail(500, 'INTERNAL_ERROR', 'ระบบขัดข้อง') : ok({ items: [ITEM()], total: 1 });
            },
        });
        wrap(<MediaListView user={ADMIN} />);
        expect(await screen.findByText('โหลดรายการสื่อไม่สำเร็จ')).toBeInTheDocument();
        expect(screen.getByRole('columnheader', { name: 'ชื่อสื่อ' })).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: /ลองใหม่|ลองอีกครั้ง/ }));
        expect(await screen.findByText('สื่อสารในที่ทำงาน')).toBeInTheDocument();
    });

    test('delete is blocked in the menu when the item is used, and a 409 lists the courses', async () => {
        routeApi({
            'GET /api/admin/media/items\\?page=1': () => ok({ items: [ITEM(), ITEM({ id: 7, title: 'ว่าง', transcript: null })], total: 2 }),
            'GET /api/admin/media/courses': () => ok([{ id: 6, title: 'การนำเสนอ' }]),
            'GET /api/admin/media/courses/6': () => ok({ id: 6, items: [{ mediaItemId: 6 }] }),
            'DELETE /api/admin/media/items/7': () => fail(409, 'MEDIA_IN_USE', 'in use', { error: { code: 'MEDIA_IN_USE', courses: [{ id: 9, title: 'คอร์สอื่น' }] } }),
        });
        wrap(<MediaListView user={ADMIN} />);
        await screen.findByText('สื่อสารในที่ทำงาน');
        await waitFor(() => expect(screen.getAllByText('1 คอร์ส').length).toBe(1));
        await userEvent.click(screen.getAllByRole('button', { name: /สื่อสารในที่ทำงาน/ }).find((b) => b.getAttribute('aria-haspopup')));
        const del = await screen.findByRole('menuitem', { name: /ลบ/ });
        expect(del).toHaveAttribute('aria-disabled', 'true');
        expect(screen.getByText('ใช้อยู่ใน 1 คอร์สสื่อ นำออกจากคอร์สก่อนจึงจะลบได้')).toBeInTheDocument();
        await userEvent.keyboard('{Escape}');

        await userEvent.click(screen.getAllByRole('button', { name: /ว่าง/ }).find((b) => b.getAttribute('aria-haspopup')));
        await userEvent.click(await screen.findByRole('menuitem', { name: /ลบ/ }));
        await userEvent.click(await screen.findByRole('button', { name: 'ลบสื่อ' }));
        expect(await screen.findByText('ลบสื่อนี้ไม่ได้')).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'คอร์สอื่น' })).toHaveAttribute('href', '/admin-dashboard/media/courses?edit=9');
    });
});

class FakeXHR {
    static last = null;
    constructor() {
        this.upload = {};
        this.headers = {};
        FakeXHR.last = this;
    }
    open(method, url) {
        this.method = method;
        this.url = url;
    }
    setRequestHeader(name, value) {
        this.headers[name.toLowerCase()] = value;
    }
    send(body) {
        this.body = body;
    }
    abort() {
        this.onabort?.();
    }
    progress(loaded, total) {
        this.upload.onprogress?.({ lengthComputable: true, loaded, total });
    }
    respond(status, data) {
        this.status = status;
        this.responseText = data ? JSON.stringify(data) : '';
        this.onload?.();
    }
}

describe('MP4 upload', () => {
    const realXHR = global.XMLHttpRequest;
    beforeEach(() => {
        global.XMLHttpRequest = FakeXHR;
        FakeXHR.last = null;
    });
    afterEach(() => {
        global.XMLHttpRequest = realXHR;
    });

    async function pickMp4(name = 'แนะนำ.mp4') {
        await userEvent.click(screen.getByRole('radio', { name: 'วิดีโอ MP4' }));
        const input = screen.getByLabelText(/ไฟล์วิดีโอ/);
        const file = new File(['....ftypisom'], name, { type: 'video/mp4' });
        fireEvent.change(input, { target: { files: [file] } });
        return file;
    }

    test('shows progress, sends an ASCII header title, then saves the Thai title by PUT', async () => {
        routeApi({ 'PUT /api/admin/media/items/91': (path, { body }) => ok({ id: 91, ...body }) });
        wrap(<MediaForm user={ADMIN} itemId={null} />);
        await pickMp4();
        const title = screen.getByLabelText(/ชื่อสื่อ/);
        await userEvent.clear(title);
        await userEvent.type(title, 'แนะนำสวัสดิการ 2569');
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        const xhr = FakeXHR.last;
        expect(xhr.url).toBe('/api/admin/media/items/upload');
        expect(xhr.headers['content-type']).toBe('video/mp4');
        expect(xhr.headers['x-media-title']).toBe('2569');
        expect(xhr.headers['x-media-category-id']).toBeUndefined();
        await act(async () => xhr.progress(42, 100));
        expect(screen.getByText('42%')).toBeInTheDocument();
        await act(async () => xhr.respond(201, { id: 91, title: '2569' }));
        await waitFor(() => expect(mockRouter.push).toHaveBeenCalledWith('/admin-dashboard/media'));
        expect(sent('PUT /api/admin/media/items/91')[0].body).toMatchObject({ title: 'แนะนำสวัสดิการ 2569', tags: [], active: true });
    });

    test('a dropped connection keeps the file and offers retry; server codes read in Thai', async () => {
        routeApi();
        wrap(<MediaForm user={ADMIN} itemId={null} />);
        await pickMp4('clip.mp4');
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        await act(async () => FakeXHR.last.progress(64, 100));
        await act(async () => FakeXHR.last.onerror());
        expect(await screen.findByText('การเชื่อมต่อขาดที่ 64% กดลองใหม่เพื่ออัปโหลดอีกครั้ง')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'ลองใหม่' }));
        await act(async () => FakeXHR.last.respond(400, { error: { code: 'INVALID_MP4', message: 'Upload is not an MP4 file' } }));
        expect(await screen.findByText('รองรับเฉพาะไฟล์ .mp4 เลือกไฟล์ใหม่')).toBeInTheDocument();
        expect(screen.queryByText('Upload is not an MP4 file')).not.toBeInTheDocument();
        expect(mockRouter.push).not.toHaveBeenCalled();
    });

    test('a non-MP4 file is rejected before any upload', async () => {
        routeApi();
        wrap(<MediaForm user={ADMIN} itemId={null} />);
        await userEvent.click(screen.getByRole('radio', { name: 'วิดีโอ MP4' }));
        fireEvent.change(screen.getByLabelText(/ไฟล์วิดีโอ/), { target: { files: [new File(['x'], 'training.mov', { type: 'video/quicktime' })] } });
        expect(await screen.findByText(/เลือกไฟล์ \.mp4/)).toBeInTheDocument();
        await userEvent.type(screen.getByLabelText(/ชื่อสื่อ/), 'ทดสอบ');
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        expect(FakeXHR.last).toBeNull();
    });

    test('YouTube: a bad link stays on the form; a good one posts the parsed id', async () => {
        routeApi({ 'POST /api/admin/media/items': (path, { body }) => ok({ id: 92, ...body }, 201) });
        wrap(<MediaForm user={INSTRUCTOR} itemId={null} />);
        await userEvent.type(screen.getByLabelText(/ชื่อสื่อ/), 'คลิป');
        await userEvent.type(screen.getByLabelText(/ลิงก์หรือรหัส YouTube/), 'https://evil.example/watch?v=M7lc1UVf-VE');
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        expect(await screen.findByText('ลิงก์หรือรหัส YouTube ไม่ถูกต้อง')).toBeInTheDocument();
        expect(sent('POST')).toHaveLength(0);
        await userEvent.clear(screen.getByLabelText(/ลิงก์หรือรหัส YouTube/));
        await userEvent.type(screen.getByLabelText(/ลิงก์หรือรหัส YouTube/), 'https://youtu.be/M7lc1UVf-VE');
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        await waitFor(() => expect(sent('POST /api/admin/media/items')).toHaveLength(1));
        const body = sent('POST /api/admin/media/items')[0].body;
        expect(body).toMatchObject({ title: 'คลิป', youtubeId: 'M7lc1UVf-VE' });
        expect(body.categoryId).toBeNull(); // instructors cannot pick a category
        expect(sent('GET /api/admin/media/categories')).toHaveLength(0);
    });
});

describe('transcript editor', () => {
    const TRANSCRIPT = {
        id: 6,
        status: 'DONE',
        mediaItem: { id: 6, title: 'สื่อสาร', type: 'YOUTUBE', youtubeId: 'M7lc1UVf-VE', durationSec: 120 },
        segments: [
            { start: 0, end: 18, text: 'ยินดีต้อนรับ' },
            { start: 18, end: 46, text: 'เริ่มจากเป้าหมาย' },
        ],
    };

    const openLine = async (n) => userEvent.click(await screen.findByRole('button', { name: new RegExp(`^แก้ไขบรรทัดที่ ${n}`) }));

    test('lines read like Figma: time chip and text only; search hits are marked', async () => {
        routeApi({ 'GET /api/admin/media/transcripts/6': () => ok(TRANSCRIPT) });
        wrap(<TranscriptEditor user={ADMIN} transcriptId="6" />);
        await screen.findByRole('button', { name: /^แก้ไขบรรทัดที่ 1/ });
        expect(screen.queryByLabelText('จบ บรรทัดที่ 1')).not.toBeInTheDocument();
        expect(document.querySelectorAll('textarea')).toHaveLength(0);
        expect(screen.getByRole('button', { name: 'เล่นจาก 00:18' })).toBeInTheDocument();
        await userEvent.type(screen.getByRole('searchbox', { name: 'ค้นหา' }), 'เป้า');
        const hit = document.querySelector('mark');
        expect(hit).toHaveTextContent('เป้า');
        expect(screen.getByText('1 จาก 1')).toBeInTheDocument();
    });

    test('click or Enter opens one line for editing; Esc and "เสร็จ" close it', async () => {
        routeApi({ 'GET /api/admin/media/transcripts/6': () => ok(TRANSCRIPT) });
        wrap(<TranscriptEditor user={ADMIN} transcriptId="6" />);
        await openLine(1);
        expect(await screen.findByLabelText('จบ บรรทัดที่ 1')).toBeInTheDocument();
        expect(screen.getByLabelText('บรรทัดที่ 1', { selector: 'textarea' })).toHaveValue('ยินดีต้อนรับ');
        await userEvent.keyboard('{Escape}');
        expect(screen.queryByLabelText('จบ บรรทัดที่ 1')).not.toBeInTheDocument();
        await waitFor(() => expect(screen.getByRole('button', { name: /^แก้ไขบรรทัดที่ 1/ })).toHaveFocus());
        await userEvent.keyboard('{Enter}');
        expect(await screen.findByLabelText('จบ บรรทัดที่ 1')).toBeInTheDocument();
        await openLine(2);
        expect(screen.queryByLabelText('จบ บรรทัดที่ 1')).not.toBeInTheDocument();
        expect(screen.getByLabelText('จบ บรรทัดที่ 2')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'เสร็จ' }));
        expect(screen.queryByLabelText('จบ บรรทัดที่ 2')).not.toBeInTheDocument();
    });

    test('times out of order or overlapping block the save and open the lines with errors', async () => {
        routeApi({ 'GET /api/admin/media/transcripts/6': () => ok(TRANSCRIPT) });
        wrap(<TranscriptEditor user={ADMIN} transcriptId="6" />);
        await openLine(1);
        const end1 = await screen.findByLabelText('จบ บรรทัดที่ 1');
        await userEvent.clear(end1);
        await userEvent.type(end1, '00:30');
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        expect(await screen.findByText('เวลาเริ่มต้องไม่ก่อนเวลาจบของบรรทัดก่อนหน้า')).toBeInTheDocument();
        expect(screen.getByLabelText('เริ่ม บรรทัดที่ 2')).toBeInTheDocument();
        expect(sent('PUT')).toHaveLength(0);

        await openLine(1);
        const again = screen.getByLabelText('จบ บรรทัดที่ 1');
        await userEvent.clear(again);
        await userEvent.type(again, '00:00');
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        expect(await screen.findByText('เวลาจบต้องหลังเวลาเริ่ม')).toBeInTheDocument();
        expect(sent('PUT')).toHaveLength(0);
    });

    test('add, remove and replace-all, then save numeric segments', async () => {
        routeApi({
            'GET /api/admin/media/transcripts/6': () => ok(TRANSCRIPT),
            'PUT /api/admin/media/transcripts/6': () => ok({ id: 6, status: 'DONE' }),
        });
        wrap(<TranscriptEditor user={ADMIN} transcriptId="6" />);
        await screen.findByRole('button', { name: /^แก้ไขบรรทัดที่ 1/ });
        await userEvent.click(screen.getByRole('button', { name: 'เพิ่มบรรทัด' }));
        await userEvent.type(await screen.findByLabelText('บรรทัดที่ 3', { selector: 'textarea' }), 'บรรทัดใหม่');
        await userEvent.type(screen.getByRole('searchbox', { name: 'ค้นหา' }), 'เป้าหมาย');
        expect(screen.getByText('1 จาก 1')).toBeInTheDocument();
        await userEvent.type(screen.getByRole('textbox', { name: 'แทนที่ด้วย' }), 'จุดหมาย');
        await userEvent.click(screen.getByRole('button', { name: 'แทนที่ทั้งหมด' }));
        await openLine(1);
        await userEvent.click(screen.getByRole('button', { name: 'ลบบรรทัดที่ 1' }));
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        await waitFor(() => expect(sent('PUT /api/admin/media/transcripts/6')).toHaveLength(1));
        expect(sent('PUT /api/admin/media/transcripts/6')[0].body).toEqual({
            segments: [
                { start: 18, end: 46, text: 'เริ่มจากจุดหมาย' },
                { start: 46, end: 51, text: 'บรรทัดใหม่' },
            ],
        });
        expect(mockRouter.push).toHaveBeenCalledWith('/admin-dashboard/media/transcripts');
    });
});

describe('media course ordering', () => {
    const COURSE = {
        id: 12,
        title: 'QA คอร์ส',
        categoryId: null,
        isPublic: false,
        seekPolicy: 'NO_SKIP_UNWATCHED',
        completionMode: 'ALL_ITEMS',
        completionPercent: null,
        items: [1, 2, 3].map((id) => ({ mediaItemId: id, sortOrder: id - 1, mediaItem: { id, title: `คลิป ${id}`, type: 'MP4', durationSec: 60 * id, active: id !== 2 } })),
    };

    test('move and remove change the order sent to PUT /items; course fields go to PUT', async () => {
        routeApi({
            'GET /api/admin/media/courses/12': () => ok(COURSE),
            'PUT /api/admin/media/courses/12': (path, { body }) => ok({ id: 12, ...body }),
            'PUT /api/admin/media/courses/12/items': () => ok([]),
        });
        wrap(<MediaCourseForm user={ADMIN} courseId="12" />);
        await screen.findByText('คลิป 3');
        expect(screen.getByText('รวมเวลา')).toBeInTheDocument();
        expect(screen.getByText('06:00')).toBeInTheDocument();
        expect(screen.getByText('ปิดใช้งาน')).toBeInTheDocument();
        await userEvent.click(screen.getByRole('button', { name: 'เลื่อน คลิป 3 ขึ้น' }));
        await userEvent.click(screen.getByRole('button', { name: 'เลื่อน คลิป 3 ขึ้น' }));
        expect(screen.getByRole('button', { name: 'เลื่อน คลิป 3 ขึ้น' })).toBeDisabled();
        await userEvent.click(screen.getByRole('button', { name: 'เอา คลิป 2 ออกจากคอร์ส' }));
        await userEvent.click(screen.getByRole('radio', { name: 'กรอได้อิสระ' }));
        await userEvent.click(screen.getByRole('button', { name: 'บันทึก' }));
        await waitFor(() => expect(sent('PUT /api/admin/media/courses/12/items')).toHaveLength(1));
        expect(sent('PUT /api/admin/media/courses/12/items')[0].body).toEqual({ mediaItemIds: [3, 1] });
        expect(sent('PUT /api/admin/media/courses/12')[0].body).toMatchObject({ title: 'QA คอร์ส', seekPolicy: 'FREE', completionMode: 'ALL_ITEMS' });
    });

    test('the picker adds only items not in the course, in the order picked', async () => {
        routeApi({
            'GET /api/admin/media/courses/12': () => ok(COURSE),
            'GET /api/admin/media/courses/picker': () => ok([{ id: 1, title: 'คลิป 1', type: 'MP4' }, { id: 4, title: 'คลิป 4', type: 'YOUTUBE', durationSec: 30 }]),
        });
        wrap(<MediaCourseForm user={ADMIN} courseId="12" />);
        await screen.findByText('คลิป 3');
        await userEvent.click(screen.getByRole('button', { name: 'เพิ่มสื่อเข้าคอร์ส' }));
        const dialog = await screen.findByRole('dialog');
        await within(dialog).findByText('คลิป 4');
        expect(within(dialog).queryByText('คลิป 1')).not.toBeInTheDocument();
        await userEvent.click(within(dialog).getByRole('checkbox', { name: 'คลิป 4' }));
        await userEvent.click(within(dialog).getByRole('button', { name: 'เพิ่ม 1 รายการ' }));
        expect(screen.getByText('4 คลิป')).toBeInTheDocument();
    });

    test('preview opens the bound course player in a new tab', async () => {
        routeApi({
            'GET /api/admin/media/courses/12': () => ok(COURSE),
            'GET /api/admin/courses': () => ok({ courses: [{ id: 54, title: 'คอร์สผูก', authoringType: 'MEDIA', mediaCourseId: 12, publishStatus: 'published' }] }),
        });
        wrap(<MediaCourseForm user={INSTRUCTOR} courseId="12" />);
        const link = await screen.findByRole('link', { name: /ดูแบบผู้เรียน/ });
        expect(link).toHaveAttribute('href', '/courses/54/play');
        expect(link).toHaveAttribute('target', '_blank');
        expect(link.getAttribute('rel')).toContain('noopener');
    });
});

describe('media categories', () => {
    const CATS = [
        { id: 1, name: 'ความปลอดภัย', sortOrder: 0 },
        { id: 2, name: 'บริการลูกค้า', sortOrder: 1 },
    ];

    test('counts per category, arrows reorder through /reorder, a category with media cannot be deleted', async () => {
        routeApi({
            'GET /api/admin/media/categories': () => ok(CATS),
            'GET /api/admin/media/items\\?page=1&categoryId=1': () => ok({ items: [], total: 3 }),
            'GET /api/admin/media/items\\?page=1&categoryId=2': () => ok({ items: [], total: 0 }),
            'GET /api/admin/media/courses': () => ok([{ id: 5, categoryId: 2 }]),
            'POST /api/admin/media/categories/reorder': () => ok({ success: true }),
            'DELETE /api/admin/media/categories/2': () => ok({ success: true }),
        });
        wrap(<MediaCategoriesAdmin user={ADMIN} />);
        const first = (await screen.findByText('ความปลอดภัย')).closest('tr');
        expect(within(first).getByText('3')).toBeInTheDocument();
        expect(within(first).getByRole('button', { name: 'เลื่อน ความปลอดภัย ขึ้น' })).toBeDisabled();
        await userEvent.click(screen.getByRole('button', { name: 'เลื่อน บริการลูกค้า ขึ้น' }));
        await waitFor(() => expect(sent('POST /api/admin/media/categories/reorder')).toHaveLength(1));
        expect(sent('POST /api/admin/media/categories/reorder')[0].body).toEqual({ ids: [2, 1] });

        await userEvent.click(screen.getAllByRole('button', { name: /ความปลอดภัย/ }).find((b) => b.getAttribute('aria-haspopup')));
        await userEvent.click(await screen.findByRole('menuitem', { name: /ลบ/ }));
        expect(await screen.findByText('ลบหมวดหมู่นี้ไม่ได้')).toBeInTheDocument();
        expect(sent('DELETE')).toHaveLength(0);
        await userEvent.click(screen.getByRole('button', { name: 'ดูสื่อในหมวดนี้' }));
        expect(mockRouter.push).toHaveBeenCalledWith('/admin-dashboard/media?category=1');
    });

    test('a duplicate name stays in the dialog with a Thai message', async () => {
        routeApi({
            'GET /api/admin/media/categories': () => ok(CATS),
            'GET /api/admin/media/items\\?page=1&categoryId=\\d+': () => ok({ items: [], total: 0 }),
            'POST /api/admin/media/categories': () => fail(409, 'CONFLICT', 'รายการนี้มีอยู่แล้ว'),
        });
        wrap(<MediaCategoriesAdmin user={ADMIN} />);
        await screen.findByText('ความปลอดภัย');
        await userEvent.click(screen.getAllByRole('button', { name: 'เพิ่มหมวดหมู่' })[0]);
        const dialog = await screen.findByRole('dialog');
        expect(within(dialog).getByLabelText('ลำดับการแสดง')).toHaveValue('3');
        await userEvent.type(within(dialog).getByLabelText(/ชื่อหมวดหมู่/), 'ความปลอดภัย');
        await userEvent.click(within(dialog).getByRole('button', { name: 'เพิ่มหมวดหมู่' }));
        expect(await within(dialog).findByText('มีหมวดหมู่ชื่อนี้แล้ว')).toBeInTheDocument();
        expect(sent('POST /api/admin/media/categories')[0].body).toEqual({ name: 'ความปลอดภัย', sortOrder: 2 });
        expect(sent('POST /api/admin/media/categories/reorder')).toHaveLength(0);
    });
});
