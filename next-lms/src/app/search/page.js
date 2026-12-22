import { Suspense } from 'react';
import CatalogShell from '@/components/catalog/CatalogShell';
import SearchView from '@/components/catalog/SearchView';
import { SearchPageSkeleton } from '@/components/catalog/Skeletons';
import { loadSearch } from '@/components/catalog/searchData';
import { getShellUser } from '@/components/catalog/shellUser';
import { parseSearchQuery } from '@/components/catalog/query';
import { c } from '@/components/catalog/strings';

// B10.1 / B10.2 global search (Figma 447:14606, 447:14856). Public page.
// Result pages are never indexed.

export async function generateMetadata({ searchParams }) {
    const query = parseSearchQuery(await searchParams);
    return {
        title: query.q ? c.metaSearchTitleFor(query.q) : c.metaSearchTitle,
        description: c.metaSearchDescription,
        robots: { index: false, follow: true },
    };
}

export default async function SearchPage({ searchParams }) {
    const query = parseSearchQuery(await searchParams);
    const user = await getShellUser();
    return (
        <CatalogShell user={user} activeHref={null}>
            <Suspense fallback={<SearchPageSkeleton />}>
                <SearchContent query={query} />
            </Suspense>
        </CatalogShell>
    );
}

async function SearchContent({ query }) {
    const result = await loadSearch(query);
    return <SearchView query={query} result={result} />;
}
