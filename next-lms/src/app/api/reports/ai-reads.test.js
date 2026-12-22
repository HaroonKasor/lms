/** @jest-environment node */

jest.mock('@/lib/server/auth', () => ({ requireSession: jest.fn() }));
jest.mock('@/lib/server/enterprise-context', () => ({ ensureDefaultOrganization: jest.fn() }));
jest.mock('@/lib/server/chat-feedback', () => ({ listChatFeedback: jest.fn(), buildWeeklyChatFeedbackInsights: jest.fn() }));
jest.mock('@/lib/server/chat-analytics', () => ({ buildChatAnalytics: jest.fn() }));

import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { listChatFeedback, buildWeeklyChatFeedbackInsights } from '@/lib/server/chat-feedback';
import { buildChatAnalytics } from '@/lib/server/chat-analytics';
import { GET as feedback } from './ai-feedback/route';
import { GET as insights } from './ai-insight-weekly/route';
import { GET as analytics } from './chat-analytics/route';

const identities = (value) => {
    if (Array.isArray(value)) return value.flatMap(identities);
    if (!value || typeof value !== 'object') return [];
    return Object.entries(value).flatMap(([key, item]) => (/(user(name|id)?|email|actor|identity|ip|agent)/i.test(key) ? [key] : []).concat(identities(item)));
};

describe('AI aggregate report reads', () => {
    beforeEach(() => {
        jest.clearAllMocks();
        requireSession.mockResolvedValue({ session: { uid: 1, isAdmin: true, organizationId: 7 }, response: null });
        ensureDefaultOrganization.mockResolvedValue(7);
        listChatFeedback.mockResolvedValue({ totalCount: 1, items: [{ actorUserId: 8, actorUsername: 'private', actorEmail: 'private@example.test', nested: { ip: '203.0.113.4' }, rating: 'up' }] });
        buildWeeklyChatFeedbackInsights.mockResolvedValue({ weekly: [{ actorUserId: 8, total: 1 }] });
        buildChatAnalytics.mockResolvedValue({ totals: { conversations: 1 }, actorEmail: 'private@example.test' });
    });

    test.each([
        ['feedback', feedback, '/api/reports/ai-feedback'], ['weekly insights', insights, '/api/reports/ai-insight-weekly'], ['chat analytics', analytics, '/api/reports/chat-analytics'],
    ])('%s denies anonymous and learner callers', async (_name, handler, path) => {
        requireSession.mockResolvedValueOnce({ response: new Response(null, { status: 401 }) });
        expect((await handler(new Request(`http://localhost${path}`))).status).toBe(401);
        requireSession.mockResolvedValueOnce({ response: new Response(null, { status: 403 }) });
        expect((await handler(new Request(`http://localhost${path}`))).status).toBe(403);
    });

    test('deep-redacts identity fields from every aggregate payload', async () => {
        for (const [handler, path] of [[feedback, '/api/reports/ai-feedback'], [insights, '/api/reports/ai-insight-weekly'], [analytics, '/api/reports/chat-analytics']]) {
            const response = await handler(new Request(`http://localhost${path}`));
            expect(response.status).toBe(200);
            expect(identities(await response.json())).toEqual([]);
        }
    });
});
