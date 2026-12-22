'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { Check, Info } from 'lucide-react';
import { Button, ConfirmDialog, ProgressBar, buttonClasses, useToast } from '@/components/ui';
import { apiFetch } from '@/lib/client/apiFetch';
import { p } from './strings';

/** Login link back to this path; the id is digits only, so `next` stays on-site. */
export function loginHref(pathId) {
    const id = String(pathId);
    if (!/^[1-9]\d{0,9}$/.test(id)) return '/login';
    return `/login?${new URLSearchParams({ next: `/paths/${id}` })}`;
}

/** Which call to action the hero shows. Pure: exported for tests. */
export function enrolView({ signedIn, progress, courseCount }) {
    if (!courseCount) return { kind: 'none' };
    if (!signedIn) return { kind: 'login' };
    if (!progress?.enrolled) return { kind: 'start' };
    if (progress.total > 0 && progress.done >= progress.total) return { kind: 'done' };
    return { kind: progress.startedAny ? 'continue' : 'first', courseId: progress.nextCourseId };
}

/**
 * Hero call to action (B3.3 → B3.3b confirm → B3.3c enrolled).
 * Anonymous: go to login and come back. Signed in: confirm, then
 * POST /api/paths/[id]/start { allCourses: true } and re-render from the server.
 */
export default function PathEnroll({ pathId, courses, progress, signedIn, hasCertificate }) {
    const router = useRouter();
    const toast = useToast();
    const [open, setOpen] = useState(false);
    const [refreshing, startTransition] = useTransition();
    const view = enrolView({ signedIn, progress, courseCount: courses.length });

    const start = async () => {
        const result = await apiFetch(`/api/paths/${encodeURIComponent(pathId)}/start`, { method: 'POST', body: { allCourses: true } });
        if (result.ok) {
            setOpen(false);
            toast.success(p.enrolled);
            startTransition(() => router.refresh());
            return;
        }
        if (result.status === 401) {
            setOpen(false);
            toast.error(p.sessionExpired);
            router.push(loginHref(pathId));
            return;
        }
        toast.error(result.error?.code === 'NOT_FOUND' || result.status >= 500 ? p.startFailed : result.error?.message || p.startFailed);
    };

    if (view.kind === 'none') return <p className="m-0 text-body text-ink-2">{p.noCourses}</p>;

    if (view.kind === 'login') {
        return (
            <Button size="lg" pill onClick={() => router.push(loginHref(pathId))} className="w-fit max-sm:w-full">
                {p.start}
            </Button>
        );
    }

    if (view.kind === 'start') {
        return (
            <>
                <Button size="lg" pill onClick={() => setOpen(true)} loading={refreshing} className="w-fit max-sm:w-full">
                    {p.start}
                </Button>
                <ConfirmDialog
                    open={open}
                    onCancel={() => setOpen(false)}
                    onConfirm={start}
                    title={p.enrolAllTitle(courses.length)}
                    confirmLabel={p.enrolAllConfirm(courses.length)}
                >
                    <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
                        {courses.map((course) => (
                            <li key={course.id} className="flex items-start gap-2.5 text-body text-ink">
                                <Check aria-hidden="true" size={16} className="mt-[3px] shrink-0 text-brand" />
                                <span className="min-w-0">{course.title}</span>
                            </li>
                        ))}
                    </ul>
                    <p className="m-0 flex items-start gap-2.5 rounded-control-sm bg-brand-soft p-3 text-body-sm text-ink">
                        <Info aria-hidden="true" size={16} className="mt-0.5 shrink-0 text-brand" />
                        <span>{p.approvalNote}</span>
                    </p>
                </ConfirmDialog>
            </>
        );
    }

    const pct = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;
    let cta;
    if (view.kind === 'done') {
        cta = hasCertificate ? (
            <Link href="/certificates" className={buttonClasses({ variant: 'primary', size: 'lg', pill: true })}>
                {p.viewCertificates}
            </Link>
        ) : null;
    } else if (view.courseId) {
        cta = (
            <Link href={`/courses/${view.courseId}`} className={buttonClasses({ variant: 'primary', size: 'lg', pill: true })}>
                {view.kind === 'continue' ? p.continue : p.goFirst}
            </Link>
        );
    }

    return (
        <div className="flex flex-col gap-5">
            <div className="flex flex-col gap-2">
                <div className="flex items-center justify-between gap-3 text-body-sm">
                    <span className="text-ink-2">{view.kind === 'done' ? p.pathDone : p.progressText(progress.done, progress.total)}</span>
                    <span className="font-semibold text-ink tabular-nums">{pct}%</span>
                </div>
                <ProgressBar value={pct} label={p.progressLabel} tone={view.kind === 'done' ? 'success' : 'brand'} />
            </div>
            {cta ? <div>{cta}</div> : null}
        </div>
    );
}
