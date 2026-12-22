import { json, learnerRoute } from '@/lib/question-bank/http';
import { parseId } from '@/lib/question-bank/errors';
import { getAttempt } from '@/lib/question-bank/attempts';

/** GET the caller's attempt (an expired one is finalised first). */
export async function GET(request, { params }) {
    return learnerRoute(request, async (session) => json({ attempt: await getAttempt(session, parseId((await params).attemptId, 'attemptId')) }));
}
