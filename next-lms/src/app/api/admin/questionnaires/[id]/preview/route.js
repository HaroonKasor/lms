import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/server/auth';
import { ensureDefaultOrganization } from '@/lib/server/enterprise-context';
import { getQuestionnaire, mapQuestionnaire, parseId, questionnaireAccess } from '@/lib/questionnaire/service';
import { questionnaireError } from '@/lib/questionnaire/errors';

export async function GET(request, { params }) {
    const auth = await requireSession(request, { requireAdmin: true, allowInstructor: true });
    if (auth.response) return questionnaireError(401, 'UNAUTHORIZED');
    const id = parseId((await params).id);
    if (!id) return questionnaireError(400, 'INVALID_ID', 'id');
    const organizationId = await ensureDefaultOrganization();
    const questionnaire = await getQuestionnaire(id, organizationId, { includeDisabled: true });
    if (!questionnaire) return questionnaireError(404, 'NOT_FOUND');
    // Same read rule as GET; not visible answers like a missing id (R5-3).
    const access = await questionnaireAccess({ questionnaire, session: auth.session, organizationId });
    if (!access.read) return questionnaireError(404, 'NOT_FOUND');
    // Preview intentionally needs no learner enrollment or bound course.
    return NextResponse.json({ mode: 'preview', questionnaire: mapQuestionnaire(questionnaire) });
}
