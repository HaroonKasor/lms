import AssessmentPage, { assessmentMetadata } from '@/components/assessment/AssessmentPage';
import { DEFAULT_ASSESSMENT_SLUG } from '@/components/assessment/assessmentData';

// B8.1–B8.4 skills assessment (Figma 446:14094 row). Public page: anyone can
// take it; saving the result needs a session.

export function generateMetadata() {
    return assessmentMetadata(DEFAULT_ASSESSMENT_SLUG);
}

export default function Page() {
    return <AssessmentPage slug={DEFAULT_ASSESSMENT_SLUG} />;
}
