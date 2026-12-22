import { Suspense } from 'react';
import { requireStaff } from '@/components/admin/common/requireStaff';
import QuestionBankAdmin from '@/components/admin/question-bank/QuestionBankAdmin';
import { q } from '@/components/admin/question-bank/strings';

// Phase 4f: question bank (docs/specs/phase4-question-bank.md). Admins see
// every bank; the API limits instructors to the banks they created and to
// their own courses' exam sets.

export const metadata = { title: q.meta, robots: { index: false, follow: false } };

export default async function QuestionBankPage() {
    const user = await requireStaff('/admin-dashboard/question-bank');
    return (
        <Suspense fallback={null}>
            <QuestionBankAdmin user={user} />
        </Suspense>
    );
}
