import { notFound } from 'next/navigation';
import CatalogShell from '@/components/catalog/CatalogShell';
import RetryError from '@/components/catalog/RetryError';
import { CONTAINER } from '@/components/catalog/layoutClasses';
import { getShellUser } from '@/components/catalog/shellUser';
import InstructorProfile from '@/components/instructor/InstructorProfile';
import { loadInstructor } from '@/components/instructor/instructorData';
import { s } from '@/components/instructor/strings';

// B9.1 public instructor profile (Figma 447:14441). Public page. Only people
// who teach a public course have one; any other id is a real HTTP 404
// (the data is awaited before anything renders, so nothing streams first).

export async function generateMetadata({ params }) {
    const { id } = await params;
    const result = await loadInstructor(id);
    if (!result.data) return { title: s.metaFallbackTitle };
    return { title: s.metaTitle(result.data.name), description: s.metaDescription(result.data.name, result.data.courseCount) };
}

export default async function InstructorPage({ params }) {
    const { id } = await params;
    const [user, result] = await Promise.all([getShellUser(), loadInstructor(id)]);
    if (result.notFound) notFound();
    return (
        <CatalogShell user={user} activeHref={null}>
            {result.data ? (
                <InstructorProfile profile={result.data} />
            ) : (
                <div className={`${CONTAINER} py-10`}>
                    <RetryError title={s.error} retryLabel={s.retry} />
                </div>
            )}
        </CatalogShell>
    );
}
