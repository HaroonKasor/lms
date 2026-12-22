/**
 * @jest-environment node
 */
import { ApiError, apiFetch, normaliseError, setUnauthorizedHandler } from './apiFetch';

function jsonResponse(status, body, headers = {}) {
    return {
        ok: status >= 200 && status < 300,
        status,
        headers: new Headers({ 'content-type': 'application/json', ...headers }),
        json: async () => body,
        text: async () => JSON.stringify(body),
    };
}

describe('apiFetch', () => {
    let fetchMock;

    beforeEach(() => {
        fetchMock = jest.fn();
        global.fetch = fetchMock;
    });

    afterEach(() => {
        delete global.fetch;
        setUnauthorizedHandler(null);
    });

    it('sends same-origin JSON and returns data on success', async () => {
        fetchMock.mockResolvedValue(jsonResponse(200, { items: [1, 2] }));
        const result = await apiFetch('/api/catalog/courses?page=2', { method: 'POST', body: { q: 'excel' } });
        expect(result).toEqual({ ok: true, status: 200, data: { items: [1, 2] } });
        const [url, init] = fetchMock.mock.calls[0];
        expect(url).toBe('/api/catalog/courses?page=2');
        expect(init.credentials).toBe('same-origin');
        expect(init.headers.Accept).toBe('application/json');
        expect(init.headers['Content-Type']).toBe('application/json');
        expect(init.body).toBe('{"q":"excel"}');
    });

    it('reads the coded error shape, keeping the specific message and field', async () => {
        fetchMock.mockResolvedValue(jsonResponse(400, { error: { code: 'INVALID_TITLE', message: 'กรอกชื่อคอร์สภาษาไทย', field: 'title' } }));
        const result = await apiFetch('/api/admin/courses', { method: 'POST', body: {} });
        expect(result.ok).toBe(false);
        expect(result.error).toEqual({ status: 400, code: 'INVALID_TITLE', message: 'กรอกชื่อคอร์สภาษาไทย', field: 'title' });
    });

    it('reads the legacy string shape as display text', async () => {
        fetchMock.mockResolvedValue(jsonResponse(409, { error: 'ผู้เรียนไม่ได้อยู่ในกลุ่มที่กำหนด' }));
        const result = await apiFetch('/api/enrollments', { method: 'POST', body: {} });
        expect(result.error).toEqual({ status: 409, code: 'HTTP_409', message: 'ผู้เรียนไม่ได้อยู่ในกลุ่มที่กำหนด', field: null });
    });

    it('replaces generic messages and tells 401 and 403 apart', async () => {
        expect(normaliseError(401, { error: 'Unauthorized' }).message).toMatch(/เข้าสู่ระบบใหม่/);
        expect(normaliseError(403, { error: { code: 'FORBIDDEN', message: 'Forbidden' } }).message).toMatch(/ไม่มีสิทธิ์/);
        expect(normaliseError(401, null).message).not.toBe(normaliseError(403, null).message);
        expect(normaliseError(500, '<html>oops</html>')).toEqual(expect.objectContaining({ code: 'INTERNAL_ERROR' }));
    });

    it('calls the app-wide 401 hook (and a per-call one instead when given)', async () => {
        const global401 = jest.fn();
        setUnauthorizedHandler(global401);
        fetchMock.mockResolvedValue(jsonResponse(401, { error: { code: 'UNAUTHORIZED', message: 'Unauthorized' } }));
        const result = await apiFetch('/api/auth/me');
        expect(result.status).toBe(401);
        expect(global401).toHaveBeenCalledWith(expect.objectContaining({ status: 401, code: 'UNAUTHORIZED' }));

        const local = jest.fn();
        await apiFetch('/api/auth/me', { onUnauthorized: local });
        expect(local).toHaveBeenCalledTimes(1);
        expect(global401).toHaveBeenCalledTimes(1);
    });

    it('does not call the 401 hook for other errors', async () => {
        const hook = jest.fn();
        setUnauthorizedHandler(hook);
        fetchMock.mockResolvedValue(jsonResponse(403, { error: { code: 'FORBIDDEN', message: 'x' } }));
        await apiFetch('/api/admin/stats');
        expect(hook).not.toHaveBeenCalled();
    });

    it('turns a network failure into NETWORK_ERROR without throwing', async () => {
        fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
        const result = await apiFetch('/api/health');
        expect(result).toEqual({
            ok: false,
            status: 0,
            data: null,
            error: expect.objectContaining({ status: 0, code: 'NETWORK_ERROR', message: expect.stringMatching(/เชื่อมต่อเซิร์ฟเวอร์ไม่ได้/) }),
        });
    });

    it('reports an aborted request as ABORTED', async () => {
        const abort = new Error('aborted');
        abort.name = 'AbortError';
        fetchMock.mockRejectedValue(abort);
        const result = await apiFetch('/api/health');
        expect(result.error.code).toBe('ABORTED');
    });

    it('passes Retry-After through on 429', async () => {
        fetchMock.mockResolvedValue(jsonResponse(429, { error: { code: 'RATE_LIMITED', message: 'Too many requests.' } }, { 'retry-after': '30' }));
        const result = await apiFetch('/api/contact', { method: 'POST', body: {} });
        expect(result.error).toEqual(expect.objectContaining({ code: 'RATE_LIMITED', retryAfter: 30 }));
        expect(result.error.message).toMatch(/รอสักครู่/);
    });

    it('refuses cross-origin and protocol-relative URLs before sending', async () => {
        await expect(apiFetch('https://evil.example/api')).rejects.toBeInstanceOf(ApiError);
        await expect(apiFetch('//evil.example/api')).rejects.toThrow(ApiError);
        await expect(apiFetch('api/relative')).rejects.toThrow(ApiError);
        expect(fetchMock).not.toHaveBeenCalled();
    });

    it('handles 204 and non-JSON bodies', async () => {
        fetchMock.mockResolvedValue({ ok: true, status: 204, headers: new Headers(), json: async () => null, text: async () => '' });
        expect(await apiFetch('/api/x', { method: 'DELETE' })).toEqual({ ok: true, status: 204, data: null });
        fetchMock.mockResolvedValue({ ok: false, status: 502, headers: new Headers({ 'content-type': 'text/html' }), text: async () => '<html>Bad gateway</html>' });
        const result = await apiFetch('/api/x');
        expect(result.error).toEqual(expect.objectContaining({ status: 502, code: 'INTERNAL_ERROR' }));
    });

    it('sends FormData untouched', async () => {
        fetchMock.mockResolvedValue(jsonResponse(201, { id: 1 }));
        const form = new FormData();
        form.append('file', 'x');
        await apiFetch('/api/upload', { method: 'POST', body: form });
        const init = fetchMock.mock.calls[0][1];
        expect(init.body).toBe(form);
        expect(init.headers['Content-Type']).toBeUndefined();
    });
});
