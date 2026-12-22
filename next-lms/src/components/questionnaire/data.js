// Server-only data for /courses/[id]/questionnaire. Never import this file
// from a client component.
//
// GET /api/courses/[id]/questionnaire is called in-process with the viewer's
// cookie (same pattern as player/data.js) so NOT_REQUIRED can redirect and an
// unknown course can 404 before anything renders. The payload is reduced to
// an allow-list (sanitizeQuestionnaire) before it reaches the browser.

import { cookieHeader, internalRequest, readJson } from '@/components/my-courses/data';
import { GET as getQuestionnaireRoute } from '@/app/api/courses/[id]/questionnaire/route';
import { sanitizeQuestionnaire } from './logic';

/** { status: 'ok', data } | { status: 'notFound' | 'unauthenticated' | 'error' } */
export async function loadQuestionnaire(courseId) {
    try {
        const response = await getQuestionnaireRoute(
            internalRequest(`/api/courses/${courseId}/questionnaire`, await cookieHeader()),
            { params: Promise.resolve({ id: String(courseId) }) },
        );
        if (response.status === 401) return { status: 'unauthenticated' };
        if (response.status === 404) return { status: 'notFound' };
        if (!response.ok) return { status: 'error' };
        const data = sanitizeQuestionnaire(await readJson(response));
        if (!data.status) return { status: 'error' };
        return { status: 'ok', data };
    } catch (error) {
        console.error('[questionnaire] load failed', { courseId, name: error?.name, code: error?.code });
        return { status: 'error' };
    }
}
