import { Suspense } from 'react';
import CatalogShell from '@/components/catalog/CatalogShell';
import { getShellUser } from '@/components/catalog/shellUser';
import PathsList from '@/components/paths/PathsList';
import { PathsListSkeleton } from '@/components/paths/Skeletons';
import { loadPathList } from '@/components/paths/pathsData';
import { p } from '@/components/paths/strings';

// B3.1 / B3.2 learning paths (Figma 444:13721, 444:13941). Public page.

export async function generateMetadata({ searchParams }) {
    const { category } = await searchParams;
    return {
        title: p.metaListTitle,
        description: p.metaListDescription,
        ...(category ? { robots: { index: false, follow: true } } : {}),
    };
}

export default async function PathsPage({ searchParams }) {
    const params = await searchParams;
    const category = typeof params.category === 'string' ? params.category : '';
    const user = await getShellUser();
    return (
        <CatalogShell user={user} activeHref={null}>
            <Suspense fallback={<PathsListSkeleton />}>
                <PathsContent category={category} />
            </Suspense>
        </CatalogShell>
    );
}

async function PathsContent({ category }) {
    const { data, error } = await loadPathList(category);
    return <PathsList data={data ?? null} error={error ?? null} />;
}
