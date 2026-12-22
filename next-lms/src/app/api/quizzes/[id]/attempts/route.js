import { json, learnerRoute } from '@/lib/question-bank/http';
import { parseId } from '@/lib/question-bank/errors';
import { startAttempt } from '@/lib/question-bank/attempts';

/** POST — start an attempt (or resume the caller's open one). 201 new, 200 resumed. */
export async function POST(request, { params }) {
    return learnerRoute(request, async (session) => {
        const { created, attempt } = await startAttempt(session, parseId((await params).id, 'quizId'));
        return json({ attempt }, created ? 201 : 200);
    }, { limit: 30, limitKey: 'quiz-start' });
}
