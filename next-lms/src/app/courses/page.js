import { Suspense } from 'react';
import CatalogShell from '@/components/catalog/CatalogShell';
import CatalogView from '@/components/catalog/CatalogView';
import { CatalogPageSkeleton } from '@/components/catalog/Skeletons';
import { loadCatalog } from '@/components/catalog/catalogData';
import { getShellUser } from '@/components/catalog/shellUser';
import { DEFAULT_SORT, hasNarrowing, parseCatalogQuery } from '@/components/catalog/query';
import { c } from '@/components/catalog/strings';

// B1.1 catalogue (Figma 472:14456 / 472:14784 / 472:15014). Public page.
// Every filter state lives in the URL; the server renders it and the client
// view only changes the URL.

export async function generateMetadata({ searchParams }) {
    const query = parseCatalogQuery(await searchParams);
    const variant = hasNarrowing(query) || query.page > 1 || query.sort !== DEFAULT_SORT;
    return {
        title: c.metaCatalogTitle,
        description: c.metaCatalogDescription,
        // Filtered and paged copies of the list stay out of search engines.
        ...(variant ? { robots: { index: false, follow: true } } : {}),
    };
}

export default async function CoursesPage({ searchParams }) {
    const query = parseCatalogQuery(await searchParams);
    const user = await getShellUser();
    return (
        <CatalogShell user={user} activeHref="/courses">
            <Suspense fallback={<CatalogPageSkeleton />}>
                <CatalogContent query={query} />
            </Suspense>
        </CatalogShell>
    );
}

async function CatalogContent({ query }) {
    const { data, error } = await loadCatalog(query);
    return <CatalogView query={data?.query ?? query} data={data ?? null} error={error ?? null} />;
}
