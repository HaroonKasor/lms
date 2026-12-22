import { json, learnerRoute } from '@/lib/question-bank/http';
import { parseId } from '@/lib/question-bank/errors';
import { submitAttempt } from '@/lib/question-bank/attempts';

/** POST {answers?} — grade once; repeats return the stored result. */
export async function POST(request, { params }) {
    return learnerRoute(request, async (session, body) => json({ attempt: await submitAttempt(session, parseId((await params).attemptId, 'attemptId'), body.answers) }), { body: true, limit: 60, limitKey: 'quiz-submit' });
}
