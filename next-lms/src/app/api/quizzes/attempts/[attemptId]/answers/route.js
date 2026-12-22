import { json, learnerRoute } from '@/lib/question-bank/http';
import { parseId } from '@/lib/question-bank/errors';
import { saveAnswers } from '@/lib/question-bank/attempts';

/** PUT {answers:[{questionId, response}]} — autosave. */
export async function PUT(request, { params }) {
    return learnerRoute(request, async (session, body) => json(await saveAnswers(session, parseId((await params).attemptId, 'attemptId'), body.answers)), { body: true, limit: 600, limitKey: 'quiz-save' });
}
