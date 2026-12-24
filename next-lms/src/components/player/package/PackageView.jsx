'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { ArrowLeft, ArrowRight, Circle, CircleCheck, CirclePlay } from 'lucide-react';
import PlayerShell from '@/components/shells/PlayerShell';
import { Button, ErrorState, Skeleton, buttonClasses, cx, useToast } from '@/components/ui';
import { colorTransition } from '@/components/ui/cx';
import PackagePage, { pageTitle } from './PackagePage';
import { getLearnerPackage, isProgressBusy, sendAnswer, sendProgress, sendProgressOnLeave } from './api';
import { pk } from './strings';

const BEACON_MS = 15_000;

/** Per-page reading state from the server's progress.pages[] (content: read, quiz: answered). */
export function pageStates(progress) {
    const out = {};
    for (const row of Array.isArray(progress?.pages) ? progress.pages : []) {
        const id = Number(row?.pageId);
        if (Number.isSafeInteger(id) && id > 0) out[id] = row.type === 'quiz' ? row.answered === true : row.read === true;
    }
    return out;
}

/** Pages panel (Figma L9.2 "หน้า" tab): done ✓ / not yet ○ / current ▶ with the left indicator. */
function PagesPanel({ pages, index, done: doneById, completed, onOpen }) {
    return (
        <ol aria-label={pk.pagesList} className="-m-4 list-none py-2">
            {pages.map((page, i) => {
                const current = i === index;
                const done = completed || doneById[page.id] === true;
                const Icon = current ? CirclePlay : done ? CircleCheck : Circle;
                return (
                    <li key={page.id}>
                        <button
                            type="button"
                            aria-current={current ? 'true' : undefined}
                            onClick={() => onOpen(i)}
                            className={cx(
                                'relative flex w-full cursor-pointer items-start gap-3 px-5 py-3 text-left outline-none',
                                'ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:-outline-offset-2 ui-focus-visible:outline-focus',
                                colorTransition,
                                current ? 'bg-brand-soft' : 'ui-hover:bg-hover',
                            )}
                        >
                            {current ? <span aria-hidden="true" className="absolute inset-y-0 left-0 w-[3px] bg-brand" /> : null}
                            <Icon aria-hidden="true" size={20} className={cx('mt-px shrink-0', current ? 'text-brand' : done ? 'text-success' : 'text-ink-3')} />
                            <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                                <span className={cx('break-words text-body font-medium', current ? 'text-brand-strong' : 'text-ink')}>{`${i + 1} · ${pageTitle(page)}`}</span>
                                {page.type === 'quiz' ? <span className="text-caption text-ink-3">{pk.quizKind}</span> : null}
                                <span className="sr-only">{current ? pk.pageCurrent : done ? pk.pageDone : pk.pageNotDone}</span>
                            </span>
                        </button>
                    </li>
                );
            })}
        </ol>
    );
}

/**
 * /courses/[id]/play?package=<id> — a native lesson package inside the course
 * player (Figma L9.2, 384:2566). Reading time is reported with beacons
 * (PUT …/progress { currentPage, watchedDelta }); the server credits it and
 * decides completion. When the tab is hidden or closed, or the learner leaves
 * the view, the last beacon goes out with navigator.sendBeacon (POST …/progress)
 * or fetch keepalive. The ✓ marks are the server's per-page state
 * (progress.pages[]: read / answered). Quiz answers go to POST …/answer; the
 * first one counts.
 */
export default function PackageView({ course, packageId }) {
    const toast = useToast();
    const backHref = `/courses/${course.id}/play`;
    const [load, setLoad] = useState({ status: 'loading', pkg: null, error: null });
    const [index, setIndex] = useState(0);
    const [done, setDone] = useState({});
    const [completed, setCompleted] = useState(false);
    const visibleSince = useRef(null);
    const indexRef = useRef(0);
    const beaconSeq = useRef(0);

    const fetchPackage = useCallback(() => {
        getLearnerPackage(packageId).then((result) => {
            if (result.ok && result.data?.package) {
                const pages = Array.isArray(result.data.package.pages) ? result.data.package.pages : [];
                const start = Math.min(Math.max(1, Number(result.data.progress?.currentPage) || 1), Math.max(1, pages.length)) - 1;
                setIndex(start);
                indexRef.current = start;
                setDone(pageStates(result.data.progress));
                setCompleted(Boolean(result.data.progress?.completed));
                setLoad({ status: 'ready', pkg: result.data.package, error: null });
            } else {
                setLoad({ status: 'error', pkg: null, error: result.error?.message || null });
            }
        });
    }, [packageId]);

    useEffect(() => {
        fetchPackage();
    }, [fetchPackage]);

    const pages = load.pkg?.pages || [];
    const total = pages.length;

    // Beacon: credit the visible time to the page that was open.
    const beacon = useCallback(
        (nextPage) => {
            if (!total) return;
            const now = Date.now();
            const delta = visibleSince.current ? (now - visibleSince.current) / 1000 : 0;
            visibleSince.current = document.visibilityState === 'visible' ? now : null;
            const seq = ++beaconSeq.current;
            sendProgress(packageId, { currentPage: nextPage, watchedDelta: delta }, () => seq !== beaconSeq.current).then((result) => {
                const progress = result.ok ? result.data?.progress : null;
                if (!progress) return;
                if (Array.isArray(progress.pages)) setDone(pageStates(progress));
                if (progress.completed) setCompleted(true);
            });
        },
        [packageId, total],
    );

    // Leaving (tab hidden / closed, view unmounted): same credit rule, sent so
    // it survives the page going away. Nothing visible since the last beacon → nothing to send.
    const leave = useCallback(() => {
        if (!total || !visibleSince.current) return;
        const delta = (Date.now() - visibleSince.current) / 1000;
        visibleSince.current = null;
        if (Math.round(delta) < 1) return;
        sendProgressOnLeave(packageId, { currentPage: indexRef.current + 1, watchedDelta: delta });
    }, [packageId, total]);

    useEffect(() => {
        if (load.status !== 'ready' || !total) return undefined;
        visibleSince.current = Date.now();
        beacon(indexRef.current + 1);
        const timer = setInterval(() => {
            if (document.visibilityState === 'visible') beacon(indexRef.current + 1);
        }, BEACON_MS);
        const onVisibility = () => {
            if (document.visibilityState === 'hidden') leave();
            else visibleSince.current = Date.now();
        };
        // pagehide covers browsers that close a visible tab without visibilitychange.
        document.addEventListener('visibilitychange', onVisibility);
        window.addEventListener('pagehide', leave);
        return () => {
            clearInterval(timer);
            document.removeEventListener('visibilitychange', onVisibility);
            window.removeEventListener('pagehide', leave);
            leave();
        };
    }, [load.status, total, beacon, leave]);

    const open = (next) => {
        if (next < 0 || next >= total || next === index) return;
        // The beacon for the page being left carries its time; the server then moves to `next`.
        indexRef.current = next;
        setIndex(next);
        beacon(next + 1);
        document.getElementById('main')?.scrollTo?.({ top: 0 });
    };

    const check = async (page, answers) => {
        const result = await sendAnswer(packageId, page.id, answers);
        if (!result.ok) {
            // Still busy after the retries: PackagePage shows the red box with a retry button.
            if (isProgressBusy(result)) return { error: result.error?.message || pk.busyMessage };
            toast.error(result.error?.message || pk.checkFailed);
            return null;
        }
        // `course` may be null (answer saved, course projection deferred): it is not needed here.
        const feedback = Array.isArray(result.data?.feedback) ? result.data.feedback : [];
        // The page counts as answered once every question on it has a first answer.
        if (feedback.length >= (page.questions?.length || 0)) setDone((prev) => ({ ...prev, [page.id]: true }));
        if (result.data?.completed) {
            if (!completed) toast.success(pk.completed);
            setCompleted(true);
        }
        return { feedback };
    };

    const title = load.pkg ? pk.packageRow(load.pkg.title) : course.title;
    const page = pages[index];
    const panelTabs = load.status === 'ready' ? [{ value: 'pages', label: pk.pagesTab, content: <PagesPanel pages={pages} index={index} done={done} completed={completed} onOpen={open} /> }] : [];

    return (
        <PlayerShell backHref={backHref} title={title} progress={total ? { done: completed ? total : index + 1, total } : undefined} progressUnit="page" panelTabs={panelTabs} defaultTab="pages">
            <div className="mx-auto flex w-full max-w-[960px] flex-col gap-5">
                {load.status === 'loading' ? (
                    <div aria-hidden="true" className="flex flex-col gap-4 rounded-card border border-line bg-surface p-8">
                        <Skeleton width="40%" height={28} />
                        <Skeleton width="90%" />
                        <Skeleton width="75%" />
                        <Skeleton width="100%" height={200} />
                    </div>
                ) : null}
                {load.status === 'error' ? (
                    <div className="rounded-card border border-line bg-surface">
                        <ErrorState
                            title={pk.loadError}
                            message={load.error}
                            retryLabel={pk.retry}
                            onRetry={() => {
                                setLoad({ status: 'loading', pkg: null, error: null });
                                fetchPackage();
                            }}
                        />
                    </div>
                ) : null}
                {page ? (
                    <>
                        <PackagePage key={page.id} packageId={packageId} page={page} onCheck={(answers) => check(page, answers)} />
                        <div className="flex flex-wrap items-center gap-4">
                            <Button variant="secondary" size="lg" pill leadingIcon={ArrowLeft} disabled={index === 0} onClick={() => open(index - 1)}>
                                {pk.prevPage}
                            </Button>
                            <p className="m-0 flex-1 text-center text-body-sm text-ink-2 tabular-nums">{pk.pageOf(index + 1, total)}</p>
                            {index < total - 1 ? (
                                <Button size="lg" pill leadingIcon={ArrowRight} onClick={() => open(index + 1)}>
                                    {pk.nextPage}
                                </Button>
                            ) : (
                                <Link href={backHref} className={buttonClasses({ size: 'lg', pill: true })}>
                                    {pk.backToClips}
                                </Link>
                            )}
                        </div>
                    </>
                ) : null}
            </div>
        </PlayerShell>
    );
}
