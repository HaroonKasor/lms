'use client';

import { useSearchParams } from 'next/navigation';
import QuestionnaireBuilder from './QuestionnaireBuilder';
import QuestionnaireList from './QuestionnaireList';
import QuestionnaireResults from './QuestionnaireResults';

const ID = /^\d{1,12}$/;

/**
 * /admin-dashboard/learn/questionnaire — one URL, full pages switched by a
 * search param (?new=1 · ?edit=<id> · ?results=<id>), so Back works.
 */
export default function QuestionnairesAdmin({ user }) {
    const params = useSearchParams();
    const edit = params.get('edit');
    const results = params.get('results');
    if (params.get('new') === '1') return <QuestionnaireBuilder key="new" user={user} editId={null} />;
    if (edit && ID.test(edit)) return <QuestionnaireBuilder key={`edit-${edit}`} user={user} editId={edit} />;
    if (results && ID.test(results)) return <QuestionnaireResults key={`results-${results}`} user={user} questionnaireId={results} />;
    return <QuestionnaireList user={user} />;
}
