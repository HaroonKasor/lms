import { Suspense } from 'react';
import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import QuestionnairesAdmin from '@/components/admin/questionnaires/QuestionnairesAdmin';
import { q } from '@/components/admin/questionnaires/strings';

// Phase 4f: questionnaires — list, builder, results, learner preview
// (Figma row 395:37694). Admin page (adminNav + proxy); the API also lets
// instructors edit their own, which a later nav change can open up.
export const metadata = { title: q.metaTitle, robots: { index: false, follow: false } };

export default async function AdminQuestionnairesPage() {
    const { user, allowed } = await requireAdminPage('/admin-dashboard/learn/questionnaire');
    if (!allowed) return <ForbiddenPage user={user} />;
    return (
        <Suspense fallback={null}>
            <QuestionnairesAdmin user={user} />
        </Suspense>
    );
}
