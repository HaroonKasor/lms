import { notFound } from 'next/navigation';
import CatalogShell from '@/components/catalog/CatalogShell';
import RetryError from '@/components/catalog/RetryError';
import { CONTAINER } from '@/components/catalog/layoutClasses';
import { getShellUser } from '@/components/catalog/shellUser';
import PathDetail from '@/components/paths/PathDetail';
import { loadPathDetail } from '@/components/paths/pathsData';
import { p } from '@/components/paths/strings';

// B3.3 path detail (Figma 445:13860, 445:14158, 445:14262). Public page; the
// enrol button needs a session and sends anonymous visitors to login.
// The data is awaited before anything renders (no Suspense here), so an
// unknown id answers a real HTTP 404 instead of a streamed 200.

export async function generateMetadata({ params }) {
    const { id } = await params;
    const result = await loadPathDetail(id, null);
    if (!result.data) return { title: p.metaListTitle };
    const { path } = result.data;
    return { title: p.metaDetailTitle(path.title), description: path.outcomeLine || path.description || p.metaListDescription };
}

export default async function PathPage({ params }) {
    const { id } = await params;
    const user = await getShellUser();
    const result = await loadPathDetail(id, user);
    if (result.notFound) notFound();
    return (
        <CatalogShell user={user} activeHref={null}>
            {result.data ? (
                <PathDetail path={result.data.path} progress={result.data.progress} signedIn={Boolean(user)} />
            ) : (
                <div className={`${CONTAINER} py-10`}>
                    <RetryError title={p.detailError} retryLabel={p.retry} />
                </div>
            )}
        </CatalogShell>
    );
}
