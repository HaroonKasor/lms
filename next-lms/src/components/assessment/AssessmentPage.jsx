import { notFound } from 'next/navigation';
import CatalogShell from '@/components/catalog/CatalogShell';
import RetryError from '@/components/catalog/RetryError';
import { CONTAINER } from '@/components/catalog/layoutClasses';
import { getShellUser } from '@/components/catalog/shellUser';
import Skeleton from '@/components/ui/Skeleton';
import AssessmentApp from './AssessmentApp';
import { loadAssessment } from './assessmentData';
import { a } from './strings';

/** Shared by /assessment (default slug) and /assessment/[slug]. Server component. */
export async function assessmentMetadata(slug) {
    const result = await loadAssessment(slug);
    return {
        title: result.data ? a.metaTitle(result.data.assessment.title) : a.metaFallbackTitle,
        description: a.metaDescription,
    };
}

export default async function AssessmentPage({ slug }) {
    // Awaited before rendering (no Suspense), so an unknown slug is a real HTTP 404.
    const [user, result] = await Promise.all([getShellUser(), loadAssessment(slug)]);
    if (result.notFound) notFound();
    return (
        <CatalogShell user={user} activeHref={null}>
            {result.data ? (
                <AssessmentApp assessment={result.data.assessment} cards={result.data.cards} paths={result.data.paths} signedIn={Boolean(user)} />
            ) : (
                <div className={`${CONTAINER} py-10`}>
                    <RetryError title={a.loadError} retryLabel={a.retry} />
                </div>
            )}
        </CatalogShell>
    );
}

export function AssessmentSkeleton() {
    return (
        <div role="status" aria-busy="true" aria-label={a.loading} className={`${CONTAINER} grid gap-10 py-16 lg:grid-cols-[minmax(0,1fr)_480px] lg:py-24`}>
            <div className="flex flex-col gap-6">
                <Skeleton width={120} height={24} rounded="rounded-pill" />
                <Skeleton width="80%" height={48} rounded="rounded-control-sm" />
                <Skeleton width="60%" height={48} rounded="rounded-control-sm" />
                <Skeleton width="50%" height={16} />
                <Skeleton width={180} height={44} rounded="rounded-pill" />
            </div>
            <Skeleton height={260} rounded="rounded-control" className="w-full" />
        </div>
    );
}
