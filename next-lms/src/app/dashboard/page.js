import { Suspense } from 'react';
import DashboardSkeleton from '@/components/learner-home/DashboardSkeleton';
import DashboardView from '@/components/learner-home/DashboardView';
import LearnerPageShell from '@/components/learner-home/LearnerPageShell';
import { loadDashboard } from '@/components/learner-home/data';
import { loadUnreadCount, requireLearner } from '@/components/learner-home/session';
import { h } from '@/components/learner-home/strings';

// B2.1 learner dashboard (Figma 470:13998), B2.1b new learner (471:14529),
// B2.1c loading (471:14704). Signed-in only: requireLearner re-checks the
// session and sends anyone else to /login?next=/dashboard. The shell renders
// at once; the sections stream in behind the B2.1c skeleton.

export const metadata = { title: h.metaTitle, robots: { index: false } };

export default async function DashboardPage() {
    const { viewer } = await requireLearner('/dashboard');
    const unreadCount = await loadUnreadCount();
    return (
        <LearnerPageShell user={viewer} unreadCount={unreadCount} activeHref="/dashboard">
            <Suspense fallback={<DashboardSkeleton />}>
                <DashboardContent viewer={viewer} />
            </Suspense>
        </LearnerPageShell>
    );
}

async function DashboardContent({ viewer }) {
    const data = await loadDashboard(viewer);
    return <DashboardView viewer={viewer} data={data} />;
}
