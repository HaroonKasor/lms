/**
 * @jest-environment jsdom
 * @jest-environment-options {"customExportConditions": ["node", "require", "default"]}
 */
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ToastProvider } from '@/components/ui/Toast';
import { apiFetch } from '@/lib/client/apiFetch';
import LessonsPanel from '../LessonsPanel';
import PackagePage from './PackagePage';
import PackageView from './PackageView';
import { decodeEntities, parseImageLine, segments, splitTitle } from './markdown';
import { pk } from './strings';

const mockRefresh = jest.fn();
jest.mock('next/navigation', () => ({ useRouter: () => ({ push: jest.fn(), refresh: mockRefresh }), usePathname: () => '/courses/1/play', useSearchParams: () => new URLSearchParams() }));
jest.mock('@/lib/client/apiFetch', () => ({ apiFetch: jest.fn() }));

const REF = '0f3c2b1a-1111-4222-8333-444455556666.png';
const ok = (data, status = 200) => Promise.resolve({ ok: true, status, data });
const PAGES = [
    { id: 1, orderNo: 1, type: 'content', markdown: `# ภาพรวม\n\nสูตร &amp; ฟังก์ชัน <b>หนา</b>\n\n![ตาราง](/api/lesson-packages/7/images/${REF})`, imageRefs: [REF], questions: [] },
    { id: 2, orderNo: 2, type: 'quiz', markdown: '# ลองทำ', imageRefs: [], questions: [{ id: 11, type: 'single', question: 'สูตรใดบวก A1 กับ B1', options: ['=A1+B1', '=A1&B1'], feedback: null }] },
];
const calls = (method, re) => apiFetch.mock.calls.filter(([path, o = {}]) => (o.method || 'GET') === method && re.test(path));

beforeEach(() => jest.clearAllMocks());

describe('markdown helpers', () => {
    test('entities decode for display, title splits, only own images count', () => {
        expect(decodeEntities('A &amp; B &lt;b&gt;')).toBe('A & B <b>');
        expect(splitTitle('# หัว\n\nเนื้อ')).toEqual({ title: 'หัว', body: 'เนื้อ' });
        expect(parseImageLine(`![x](/api/lesson-packages/7/images/${REF})`, 7)).toEqual({ caption: 'x', ref: REF });
        expect(parseImageLine(`![x](/api/lesson-packages/8/images/${REF})`, 7)).toBeNull();
        expect(parseImageLine('![x](https://evil.example/a.png)', 7)).toBeNull();
        expect(parseImageLine('![x](javascript:alert(1))', 7)).toBeNull();
        expect(segments(`a\n![x](/api/lesson-packages/7/images/${REF})\nb`, 7).map((p) => p.type)).toEqual(['md', 'image', 'md']);
    });

    test('plain stored text renders as typed; old entities decode exactly once (no double decoding)', () => {
        expect(decodeEntities('a & b < c')).toBe('a & b < c');
        expect(decodeEntities('&amp;lt;script&amp;gt;')).toBe('&lt;script&gt;');
        expect(splitTitle('# A &amp;amp; B').title).toBe('A &amp; B');
        // An image caption is decoded once by splitTitle, not again by parseImageLine.
        const { body } = splitTitle(`# t\n\n![x &amp;lt; y](/api/lesson-packages/7/images/${REF})`);
        expect(segments(body, 7)[0]).toEqual({ type: 'image', caption: 'x &lt; y', ref: REF });
    });
});

describe('PackagePage', () => {
    test('renders text as text (no raw HTML) and the package image from its own route', () => {
        const { container } = render(<PackagePage packageId={7} page={PAGES[0]} />);
        expect(screen.getByRole('heading', { name: 'ภาพรวม' })).toBeInTheDocument();
        expect(screen.getByText(/สูตร & ฟังก์ชัน <b>หนา<\/b>/)).toBeInTheDocument();
        expect(container.querySelector('b')).toBeNull();
        expect(screen.getByRole('img', { name: 'ตาราง' })).toHaveAttribute('src', `/api/lesson-packages/7/images/${REF}`);
    });

    test('after the first check the answers lock and the first-answer rule is shown', async () => {
        const onCheck = jest.fn(async () => ({ feedback: [{ questionId: 11, correct: false, feedback: 'ใช้เครื่องหมาย +' }] }));
        render(<PackagePage packageId={7} page={PAGES[1]} onCheck={onCheck} />);
        const check = screen.getByRole('button', { name: pk.check });
        expect(check).toBeDisabled();
        await userEvent.click(screen.getByRole('radio', { name: '=A1&B1' }));
        await userEvent.click(check);
        expect(onCheck).toHaveBeenCalledWith({ 11: ['=A1&B1'] });
        expect(await screen.findByText(pk.incorrect)).toBeInTheDocument();
        expect(screen.getByText(pk.firstAnswerCounts)).toBeInTheDocument();
        expect(screen.queryByRole('button', { name: pk.check })).not.toBeInTheDocument();
        expect(screen.getByRole('radio', { name: '=A1+B1' })).toBeDisabled();
    });
});

describe('LessonsPanel companions', () => {
    const CLIPS = [{ key: 1, title: 'คลิปแรก', durationSec: 60 }, { key: 2, title: 'คลิปสอง', durationSec: 60 }];
    const STATES = [{ status: 'done', current: false }, { status: 'notStarted', current: true }];

    test('package row links into the player; a course book opens the reader in a new tab at the last page (no extra request)', () => {
        render(
            <LessonsPanel
                items={[]}
                states={[]}
                onOpen={() => {}}
                courseId={9}
                companions={{ status: 'ok', packages: [{ id: 3, title: 'สูตรพื้นฐาน', pageCount: 8, sectionId: 460, order: 2, progress: { currentPage: 2, completed: false, score: null } }], books: [{ id: 5, title: 'คู่มือสูตร', pageCount: 128, sectionId: null, order: null, progress: { lastPage: 42, completed: false } }] }}
            />,
        );
        expect(screen.getByRole('link', { name: /แพ็กเกจบทเรียน · สูตรพื้นฐาน/ })).toHaveAttribute('href', '/courses/9/play?package=3');
        expect(screen.getByText(pk.companionHeading)).toBeInTheDocument();
        const book = screen.getByRole('link', { name: new RegExp(pk.openBookFrom(42)) });
        expect(book).toHaveAttribute('href', '/books/5');
        expect(book).toHaveAttribute('target', '_blank');
        expect(book).toHaveAttribute('rel', expect.stringContaining('noopener'));
        expect(apiFetch).not.toHaveBeenCalled();
    });

    test('rows follow the section order around the clips; course-level books stay under หนังสือประกอบ', () => {
        const companions = {
            status: 'ok',
            packages: [{ id: 3, title: 'ก่อนคลิป', pageCount: 2, sectionId: 10, order: 1, progress: null }, { id: 4, title: 'หลังคลิป', pageCount: 2, sectionId: 12, order: 3, progress: { currentPage: 2, completed: true, score: 100 } }],
            books: [{ id: 5, title: 'หนังสือบท', pageCount: 3, sectionId: 13, order: 4, progress: { lastPage: 3, completed: true } }, { id: 6, title: 'หนังสือคอร์ส', pageCount: 9, sectionId: null, order: null, progress: null }],
        };
        render(<LessonsPanel items={CLIPS} states={STATES} onOpen={() => {}} courseId={9} companions={companions} />);
        const list = screen.getByRole('list', { name: /./ });
        const names = within(list).getAllByRole('listitem').map((li) => li.textContent);
        expect(names[0]).toMatch('ก่อนคลิป');
        expect(names[1]).toMatch('คลิปแรก');
        expect(names[2]).toMatch('คลิปสอง');
        expect(names[3]).toMatch('หลังคลิป');
        expect(names[4]).toMatch('หนังสือบท');
        expect(names.join(' ')).not.toMatch('หนังสือคอร์ส');
        const section = screen.getByRole('heading', { name: pk.companionHeading }).parentElement;
        expect(within(section).getByText('หนังสือคอร์ส')).toBeInTheDocument();
        // Done state comes from the companions' progress.
        expect(screen.getByRole('link', { name: /หลังคลิป/ })).toHaveTextContent(pk.packageDone);
        expect(screen.getByRole('link', { name: /หนังสือบท/ }).getAttribute('aria-label')).toContain(pk.bookDone);
    });

    test('a companions load failure shows the red box with a retry that refreshes the page', async () => {
        render(<LessonsPanel items={CLIPS} states={STATES} onOpen={() => {}} courseId={9} companions={{ status: 'error', packages: [], books: [] }} />);
        expect(screen.getByRole('alert')).toHaveTextContent(pk.companionsError);
        await userEvent.click(screen.getByRole('button', { name: pk.retry }));
        expect(mockRefresh).toHaveBeenCalled();
    });
});

describe('PackageView', () => {
    test('beacons send currentPage (never completed); answers POST pageId + answers', async () => {
        apiFetch.mockImplementation((path, options = {}) => {
            if (path === '/api/lesson-packages/7' && !options.method) return ok({ package: { id: 7, title: 'สูตรพื้นฐาน', pages: PAGES }, progress: { currentPage: 2, completed: false } });
            if (/progress$/.test(path)) return ok({ progress: { currentPage: options.body.currentPage, completed: false } });
            if (/answer$/.test(path)) return ok({ correct: true, feedback: [{ questionId: 11, correct: true, feedback: null }], score: 100, completed: true });
            return ok({});
        });
        render(
            <ToastProvider>
                <PackageView course={{ id: 9, title: 'Excel' }} packageId={7} />
            </ToastProvider>,
        );
        expect(await screen.findByRole('heading', { name: 'ลองทำ' })).toBeInTheDocument();
        await waitFor(() => expect(calls('PUT', /progress$/).length).toBeGreaterThan(0));
        for (const [, options] of calls('PUT', /progress$/)) {
            expect(Object.keys(options.body).sort()).toEqual(expect.arrayContaining(['currentPage']));
            expect(options.body).not.toHaveProperty('completed');
        }
        await userEvent.click(screen.getByRole('radio', { name: '=A1+B1' }));
        await userEvent.click(screen.getByRole('button', { name: pk.check }));
        await waitFor(() => expect(calls('POST', /answer$/)).toHaveLength(1));
        expect(calls('POST', /answer$/)[0][1].body).toEqual({ pageId: 2, answers: { 11: ['=A1+B1'] } });
        const panel = screen.getByRole('list', { name: pk.pagesList });
        await userEvent.click(within(panel).getByRole('button', { name: /1 · ภาพรวม/ }));
        await waitFor(() => expect(calls('PUT', /progress$/).some(([, o]) => o.body.currentPage === 1)).toBe(true));
    });

    test('the ✓ marks come from progress.pages[] (read / answered), not from the page position', async () => {
        const pages = [PAGES[0], { ...PAGES[0], id: 3, markdown: '# สอง' }, PAGES[1]];
        apiFetch.mockImplementation((path, options = {}) => {
            if (path === '/api/lesson-packages/7' && !options.method) {
                return ok({
                    package: { id: 7, title: 'สูตรพื้นฐาน', pages },
                    progress: { currentPage: 3, completed: false, pages: [{ pageId: 1, type: 'content', read: false, readSeconds: 4 }, { pageId: 3, type: 'content', read: true, readSeconds: 10 }, { pageId: 2, type: 'quiz', answered: false }] },
                });
            }
            return ok({ progress: null });
        });
        render(
            <ToastProvider>
                <PackageView course={{ id: 9, title: 'Excel' }} packageId={7} />
            </ToastProvider>,
        );
        const panel = await screen.findByRole('list', { name: pk.pagesList });
        expect(within(panel).getByRole('button', { name: /1 · ภาพรวม/ })).toHaveTextContent(pk.pageNotDone);
        expect(within(panel).getByRole('button', { name: /2 · สอง/ })).toHaveTextContent(pk.pageDone);
        expect(within(panel).getByRole('button', { name: /3 · ลองทำ/ })).toHaveTextContent(pk.pageCurrent);
    });

    test('hiding the tab sends the last beacon with navigator.sendBeacon (POST, text body), not apiFetch', async () => {
        jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] });
        const sendBeacon = jest.fn(() => true);
        Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: sendBeacon });
        let visibility = 'visible';
        Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => visibility });
        apiFetch.mockImplementation((path, options = {}) => {
            if (path === '/api/lesson-packages/7' && !options.method) return ok({ package: { id: 7, title: 'สูตรพื้นฐาน', pages: PAGES }, progress: { currentPage: 1, completed: false, pages: [] } });
            return ok({ progress: { currentPage: 1, completed: false, pages: [] } });
        });
        try {
            render(
                <ToastProvider>
                    <PackageView course={{ id: 9, title: 'Excel' }} packageId={7} />
                </ToastProvider>,
            );
            await act(async () => {
                await jest.advanceTimersByTimeAsync(0);
            });
            expect(screen.getByRole('heading', { name: 'ภาพรวม' })).toBeInTheDocument();
            const putsBefore = calls('PUT', /progress$/).length;
            await act(async () => {
                jest.advanceTimersByTime(7000);
                visibility = 'hidden';
                document.dispatchEvent(new Event('visibilitychange'));
            });
            expect(sendBeacon).toHaveBeenCalledTimes(1);
            const [url, body] = sendBeacon.mock.calls[0];
            expect(url).toBe('/api/lesson-packages/7/progress');
            expect(typeof body).toBe('string');
            expect(JSON.parse(body)).toEqual({ currentPage: 1, watchedDelta: 7 });
            expect(calls('PUT', /progress$/).length).toBe(putsBefore);
            // pagehide right after: nothing visible since → no second beacon.
            await act(async () => {
                window.dispatchEvent(new Event('pagehide'));
            });
            expect(sendBeacon).toHaveBeenCalledTimes(1);
        } finally {
            jest.useRealTimers();
            delete navigator.sendBeacon;
            delete document.visibilityState;
        }
    });

    test('without sendBeacon the leave beacon falls back to fetch keepalive PUT with the same body', async () => {
        const fetchMock = jest.fn(() => Promise.resolve({ ok: true }));
        const realFetch = global.fetch;
        global.fetch = fetchMock;
        const { sendProgressOnLeave } = jest.requireActual('./api');
        try {
            expect(sendProgressOnLeave(7, { currentPage: 2, watchedDelta: 12.4 })).toBe('fetch');
            const [url, init] = fetchMock.mock.calls[0];
            expect(url).toBe('/api/lesson-packages/7/progress');
            expect(init).toMatchObject({ method: 'PUT', keepalive: true, credentials: 'same-origin', headers: { 'content-type': 'application/json' } });
            expect(JSON.parse(init.body)).toEqual({ currentPage: 2, watchedDelta: 12 });
            // A refused beacon (queue full) also falls back.
            Object.defineProperty(navigator, 'sendBeacon', { configurable: true, value: () => false });
            expect(sendProgressOnLeave(7, { currentPage: 2, watchedDelta: 99999 })).toBe('fetch');
            expect(JSON.parse(fetchMock.mock.calls[1][1].body).watchedDelta).toBe(3600);
        } finally {
            global.fetch = realFetch;
            delete navigator.sendBeacon;
        }
    });

    test('a load error shows retry', async () => {
        apiFetch.mockResolvedValue({ ok: false, status: 403, data: null, error: { status: 403, code: 'NOT_ENROLLED', message: 'ต้องลงทะเบียนหลักสูตรนี้ก่อน' } });
        render(
            <ToastProvider>
                <PackageView course={{ id: 9, title: 'Excel' }} packageId={7} />
            </ToastProvider>,
        );
        expect(await screen.findByText('ต้องลงทะเบียนหลักสูตรนี้ก่อน')).toBeInTheDocument();
        expect(screen.getByRole('button', { name: pk.retry })).toBeInTheDocument();
    });

    describe('answer: 409 PROGRESS_BUSY', () => {
        const BUSY_MSG = 'มีการบันทึกความคืบหน้าพร้อมกัน กรุณาลองใหม่';
        const busy = () => Promise.resolve({ ok: false, status: 409, data: null, error: { status: 409, code: 'PROGRESS_BUSY', message: BUSY_MSG } });
        const answered = (extra = {}) => ok({ correct: true, feedback: [{ questionId: 11, correct: true, feedback: null }], score: 100, completed: false, ...extra });

        // `answerResults` are consumed in order by POST …/answer; everything else succeeds.
        async function setup(answerResults) {
            const queue = [...answerResults];
            apiFetch.mockImplementation((path, options = {}) => {
                if (path === '/api/lesson-packages/7' && !options.method) return ok({ package: { id: 7, title: 'สูตรพื้นฐาน', pages: PAGES }, progress: { currentPage: 2, completed: false } });
                if (/progress$/.test(path)) return ok({ progress: { currentPage: 2, completed: false } });
                if (/answer$/.test(path)) return queue.shift()();
                return ok({});
            });
            render(
                <ToastProvider>
                    <PackageView course={{ id: 9, title: 'Excel' }} packageId={7} />
                </ToastProvider>,
            );
            await act(async () => {
                await jest.advanceTimersByTimeAsync(0);
            });
            fireEvent.click(screen.getByRole('radio', { name: '=A1+B1' }));
            await act(async () => {
                fireEvent.click(screen.getByRole('button', { name: pk.check }));
                await jest.advanceTimersByTimeAsync(0);
            });
        }
        const advance = (ms) =>
            act(async () => {
                await jest.advanceTimersByTimeAsync(ms);
            });

        beforeEach(() => jest.useFakeTimers({ doNotFake: ['queueMicrotask', 'nextTick', 'setImmediate'] }));
        afterEach(() => jest.useRealTimers());

        test('409 then 200 succeeds silently after a short backoff', async () => {
            await setup([busy, () => answered()]);
            expect(calls('POST', /answer$/)).toHaveLength(1);
            expect(screen.queryByRole('alert')).not.toBeInTheDocument();
            await advance(500);
            expect(calls('POST', /answer$/)).toHaveLength(2);
            expect(screen.getByText(pk.correct)).toBeInTheDocument();
            expect(screen.queryByRole('alert')).not.toBeInTheDocument();
            expect(screen.queryByText(BUSY_MSG)).not.toBeInTheDocument();
        });

        test('3 x 409 shows the server message in the red box; the retry button sends again and succeeds', async () => {
            await setup([busy, busy, busy, () => answered()]);
            await advance(3000);
            expect(calls('POST', /answer$/)).toHaveLength(3);
            expect(screen.getByRole('alert')).toHaveTextContent(BUSY_MSG);
            // The answer may already be stored: the inputs stay locked while the box is shown.
            expect(screen.getByRole('radio', { name: '=A1&B1' })).toBeDisabled();
            expect(screen.getByRole('radio', { name: '=A1+B1' })).toBeDisabled();
            // One clear action: the submit button is hidden next to ลองใหม่.
            expect(screen.queryByRole('button', { name: pk.check })).not.toBeInTheDocument();
            await act(async () => {
                fireEvent.click(screen.getByRole('button', { name: pk.retry }));
                await jest.advanceTimersByTimeAsync(0);
            });
            expect(calls('POST', /answer$/)).toHaveLength(4);
            expect(screen.queryByRole('alert')).not.toBeInTheDocument();
            expect(screen.getByText(pk.firstAnswerCounts)).toBeInTheDocument();
        });

        test('other error codes are not retried', async () => {
            const forbidden = () => Promise.resolve({ ok: false, status: 403, data: null, error: { status: 403, code: 'NOT_ENROLLED', message: 'ต้องลงทะเบียนหลักสูตรนี้ก่อน' } });
            const conflict = () => Promise.resolve({ ok: false, status: 409, data: null, error: { status: 409, code: 'SOMETHING_ELSE', message: 'อย่างอื่น' } });
            await setup([forbidden, () => answered(), conflict]);
            await advance(5000);
            expect(calls('POST', /answer$/)).toHaveLength(1);
            expect(screen.queryByRole('button', { name: pk.retry })).not.toBeInTheDocument();
            // a 409 with another code behaves the same: one call only
            apiFetch.mockClear();
            const { sendAnswer } = jest.requireActual('./api');
            apiFetch.mockImplementation(conflict);
            await act(async () => {
                const pending = sendAnswer(7, 2, { 11: ['x'] });
                await jest.advanceTimersByTimeAsync(5000);
                expect((await pending).error.code).toBe('SOMETHING_ELSE');
            });
            expect(apiFetch).toHaveBeenCalledTimes(1);
        });

        test('a busy progress beacon is not retried once a newer beacon was sent', async () => {
            const { sendProgress } = jest.requireActual('./api');
            apiFetch.mockImplementation(() => busy());
            let latest = 1;
            await act(async () => {
                const first = sendProgress(7, { currentPage: 2, watchedDelta: 1 }, () => latest !== 1);
                latest = 2; // beacon B was sent while A waits to retry
                await jest.advanceTimersByTimeAsync(5000);
                expect((await first).status).toBe(409);
            });
            expect(apiFetch).toHaveBeenCalledTimes(1);
            // A beacon that is still the latest keeps the 3-attempt retry.
            apiFetch.mockClear();
            await act(async () => {
                const second = sendProgress(7, { currentPage: 3, watchedDelta: 1 }, () => false);
                await jest.advanceTimersByTimeAsync(5000);
                await second;
            });
            expect(apiFetch).toHaveBeenCalledTimes(3);
        });

        test('PackageView: a busy beacon is not retried after the learner moved on (2 PUTs, last is page 3)', async () => {
            const four = [1, 2, 3, 4].map((id) => ({ id, orderNo: id, type: 'content', markdown: `# หน้า ${id}`, imageRefs: [], questions: [] }));
            let first = true;
            apiFetch.mockImplementation((path, options = {}) => {
                if (path === '/api/lesson-packages/7' && !options.method) return ok({ package: { id: 7, title: 'สูตรพื้นฐาน', pages: four }, progress: { currentPage: 2, completed: false } });
                if (/progress$/.test(path)) {
                    if (first) {
                        first = false;
                        return busy();
                    }
                    return ok({ progress: { currentPage: options.body.currentPage, completed: false } });
                }
                return ok({});
            });
            render(
                <ToastProvider>
                    <PackageView course={{ id: 9, title: 'Excel' }} packageId={7} />
                </ToastProvider>,
            );
            await act(async () => {
                await jest.advanceTimersByTimeAsync(0);
            });
            expect(calls('PUT', /progress$/)).toHaveLength(1);
            await act(async () => {
                fireEvent.click(screen.getByRole('button', { name: pk.nextPage }));
                await jest.advanceTimersByTimeAsync(3000);
            });
            const puts = calls('PUT', /progress$/);
            expect(puts).toHaveLength(2);
            expect(puts[1][1].body.currentPage).toBe(3);
        });

        test('course: null in a 200 keeps rendering and counts the answer', async () => {
            await setup([() => answered({ course: null, completed: true })]);
            expect(screen.queryByRole('alert')).not.toBeInTheDocument();
            expect(screen.getByText(pk.firstAnswerCounts)).toBeInTheDocument();
            expect(screen.getByRole('heading', { name: 'ลองทำ' })).toBeInTheDocument();
        });
    });
});
