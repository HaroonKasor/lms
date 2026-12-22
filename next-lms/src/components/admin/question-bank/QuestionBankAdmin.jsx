'use client';

import { useSearchParams } from 'next/navigation';
import BankList from './BankList';
import BankWorkspace from './BankWorkspace';
import ExamSetBuilder from './ExamSetBuilder';
import ExamSetList from './ExamSetList';
import ImportView from './ImportView';
import QuestionEditor from './QuestionEditor';

const ID = /^\d{1,12}$/;

/**
 * One route, several views (search params, like the media library):
 *   (none)                  bank list
 *   ?tab=sets               exam sets
 *   ?set=new | ?set=<id>    exam set builder
 *   ?bank=<id>              bank workspace (categories + questions)
 *   ?bank=<id>&question=new | <id>   question editor
 *   ?bank=<id>&import=1     CSV import
 */
export default function QuestionBankAdmin({ user }) {
    const params = useSearchParams();
    const set = params.get('set');
    const bank = params.get('bank');
    const question = params.get('question');
    if (set === 'new' || (set && ID.test(set))) return <ExamSetBuilder key={`s-${set}`} user={user} setId={set} />;
    if (bank && ID.test(bank)) {
        if (params.get('import') === '1') return <ImportView key={`i-${bank}`} user={user} bankId={bank} />;
        if (question === 'new' || (question && ID.test(question))) return <QuestionEditor key={`q-${bank}-${question}`} user={user} bankId={bank} questionId={question} />;
        return <BankWorkspace key={`b-${bank}`} user={user} bankId={bank} />;
    }
    if (params.get('tab') === 'sets') return <ExamSetList user={user} />;
    return <BankList user={user} />;
}
