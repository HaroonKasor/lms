import CatalogShell from '@/components/catalog/CatalogShell';
import { requireLearner } from '@/components/catalog/shellUser';
import ResultsView from '@/components/results/ResultsView';
import { r } from '@/components/results/strings';

// L5.2 learning results (Figma 282:1267). Signed-in learners only; reads
// /api/my-learning-summary, /api/enrollments (scores) and
// /api/reports/my-course (study time per course).

export const metadata = { title: r.metaTitle, robots: { index: false, follow: false } };

export default async function TrainingResultsPage() {
    const user = await requireLearner('/training-results');
    return (
        <CatalogShell user={user} activeHref={null}>
            <ResultsView />
        </CatalogShell>
    );
}
