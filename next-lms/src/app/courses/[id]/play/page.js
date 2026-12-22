import { notFound, redirect } from 'next/navigation';
import { parseCourseId } from '@/components/course-detail/data';
import { loadPlayerPage } from '@/components/player/data';
import PlayerView from '@/components/player/PlayerView';
import PackageView from '@/components/player/package/PackageView';
import PlayerLoadError from '@/components/player/PlayerLoadError';
import PlayerBlocked from '@/components/player/PlayerBlocked';
import { parseIdParam, parseStartParam } from '@/components/player/time';

// Media-course player (B3.x). Section-based courses keep /courses/[id]/learn.
export const metadata = {
    robots: { index: false, follow: false },
};

const TABS = new Set(['lessons', 'transcript', 'notes', 'ai']);

/** Only the params the player understands survive a redirect to /login. */
function playPath(id, query) {
    const keep = new URLSearchParams();
    const t = parseStartParam(query?.t);
    const clip = parseIdParam(query?.clip);
    const tab = typeof query?.tab === 'string' && TABS.has(query.tab) ? query.tab : null;
    const pkg = parseIdParam(query?.package);
    if (pkg) keep.set('package', String(pkg));
    if (clip) keep.set('clip', String(clip));
    if (t !== null) keep.set('t', String(t));
    if (tab) keep.set('tab', tab);
    const search = keep.toString();
    return `/courses/${id}/play${search ? `?${search}` : ''}`;
}

export default async function CoursePlayPage({ params, searchParams }) {
    const id = parseCourseId((await params).id);
    if (!id) notFound();
    const query = (await searchParams) || {};
    const result = await loadPlayerPage(id);

    if (result.status === 'notFound') notFound();
    if (result.status === 'unauthenticated') redirect(`/login?next=${encodeURIComponent(playPath(id, query))}`);
    if (result.status === 'notMedia') redirect(`/courses/${id}/learn`);
    if (result.status === 'notEnrolled') redirect(`/courses/${id}?toast=not-enrolled`);
    if (result.status === 'notAvailable') redirect(`/courses/${id}?toast=not-available`);
    if (result.status === 'blocked') return <PlayerBlocked course={result.course} code={result.code} message={result.message} />;
    if (result.status !== 'ok') return <PlayerLoadError courseId={id} />;

    // ?package=<id>: a lesson package of this course, read inside the player (L9.2).
    const packageId = parseIdParam(query.package);
    if (packageId && result.companions?.packages.some((item) => item.id === packageId)) {
        return <PackageView course={result.course} packageId={packageId} />;
    }

    return (
        <PlayerView
            companions={result.companions}
            course={result.course}
            player={result.player}
            startAt={parseStartParam(query.t)}
            startClip={parseIdParam(query.clip)}
            initialTab={typeof query.tab === 'string' && TABS.has(query.tab) ? query.tab : 'lessons'}
        />
    );
}
