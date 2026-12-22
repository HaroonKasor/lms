import AssessmentPage, { assessmentMetadata } from '@/components/assessment/AssessmentPage';

// Any other published assessment by slug. Unknown or draft → not found.

export async function generateMetadata({ params }) {
    const { slug } = await params;
    return assessmentMetadata(slug);
}

export default async function Page({ params }) {
    const { slug } = await params;
    return <AssessmentPage slug={slug} />;
}
