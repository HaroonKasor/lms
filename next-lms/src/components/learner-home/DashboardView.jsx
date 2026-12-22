'use client';

import { Suspense, use, useTransition } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Library, MapPin, Target } from 'lucide-react';
import { CourseCard, EmptyState, ErrorState, cx } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { CardsSkeleton, HeroSkeleton, ListPanelSkeleton, PathSkeleton, WeeklySkeleton } from './DashboardSkeleton';
import { CertificatesPanel, ContinueHero, LearningCards, PANEL, PathPanel, Recommendations, SectionHead, TasksPanel, WeeklyCard } from './sections';
import { h } from './strings';

export const CONTAINER = 'mx-auto w-full max-w-[1440px] px-4 sm:px-10 xl:px-[120px]';

function StartOption({ href, icon: Icon, title, meta, featured = false }) {
    return (
        <Link
            href={href}
            className={cx(
                'group relative flex min-w-0 flex-col gap-4 rounded-control border p-5 sm:p-6',
                featured ? 'border-brand-line bg-brand-soft' : 'border-line bg-surface ui-hover:border-line-strong',
                colorTransition,
                focusRing,
            )}
        >
            <div className="flex items-start justify-between gap-3">
                <span aria-hidden="true" className={cx('inline-flex size-10 items-center justify-center rounded-control-sm', featured ? 'bg-brand text-on-brand' : 'bg-brand-soft text-brand')}>
                    <Icon size={20} />
                </span>
                {featured ? <span className="rounded-pill bg-surface px-2.5 py-[3px] text-caption font-medium text-brand-strong">{h.forBeginners}</span> : null}
            </div>
            <span className="text-h4 text-ink">{title}</span>
            <span className="flex items-center justify-between gap-3">
                <span className="text-body-sm text-ink-2 tabular-nums">{meta}</span>
                <ArrowRight aria-hidden="true" size={18} className="shrink-0 text-brand transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none" />
            </span>
        </Link>
    );
}

/** B2.1b (471:14529): no courses yet — three ways to start, then popular beginner courses. */
function NewLearner({ viewer, data }) {
    const { start, popular } = data;
    return (
        <div className={cx(CONTAINER, 'flex flex-col gap-10 pb-16 pt-8 sm:pb-[88px] sm:pt-10')}>
            <section aria-labelledby="welcome-title" className={cx(PANEL, 'flex flex-col gap-6 p-5 shadow-elev-sm sm:gap-8 sm:p-8')}>
                <h1 id="welcome-title" className="m-0 text-h2 text-ink sm:text-h1">{h.welcome(viewer.firstName)}</h1>
                <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                    <StartOption
                        featured
                        href="/assessment"
                        icon={Target}
                        title={h.startAssessment}
                        meta={start.assessment ? h.assessmentMeta(start.assessment.questions, start.assessment.minutes) : ''}
                    />
                    <StartOption href="/paths" icon={MapPin} title={h.choosePath} meta={h.pathCount(start.pathCount)} />
                    <StartOption href="/courses" icon={Library} title={h.allCourses} meta={h.courseCount(start.courseCount, start.allFree)} />
                </div>
            </section>
            <section aria-labelledby="popular-title" className="flex flex-col gap-4">
                <SectionHead id="popular-title" title={h.popularTitle} href="/courses" linkLabel={h.seeAll} />
                {popular.length ? (
                    <ul className="m-0 grid list-none grid-cols-1 gap-4 p-0 sm:grid-cols-2 lg:grid-cols-4 lg:gap-6">
                        {popular.map((course) => (
                            <li key={course.id} className="min-w-0">
                                <CourseCard course={course} />
                            </li>
                        ))}
                    </ul>
                ) : (
                    <div className={PANEL}>
                        <EmptyState title={h.popularEmpty} />
                    </div>
                )}
            </section>
        </div>
    );
}

const isThenable = (value) => Boolean(value) && typeof value.then === 'function';

/**
 * One dashboard section. `source` is the loader's promise of { ok, value }
 * (or, in tests, that object / a plain value). It suspends into its own
 * skeleton, fails into its own red box, and its retry refreshes the page
 * data inside a transition: only this section shows its skeleton meanwhile,
 * every other section keeps what it already shows.
 */
function Resolved({ source, skeleton, children }) {
    const router = useRouter();
    const [retrying, startRetry] = useTransition();
    const settled = isThenable(source) ? use(source) : source;
    const result = settled && typeof settled === 'object' && 'ok' in settled ? settled : { ok: true, value: settled };
    if (retrying) return skeleton;
    const retry = () => startRetry(() => router.refresh());
    return children(result.ok ? result.value : null, { error: !result.ok, onRetry: retry });
}

function Section({ source, skeleton, children }) {
    return (
        <Suspense fallback={skeleton}>
            <Resolved source={source} skeleton={skeleton}>{children}</Resolved>
        </Suspense>
    );
}

/**
 * B2.1 learner dashboard (Figma 470:13998). Every section streams from the
 * server loader on its own and fails / retries on its own; only a failed
 * course list fails the page with a retry.
 */
export default function DashboardView({ viewer, data }) {
    const router = useRouter();
    const retry = () => router.refresh();

    if (!data || data.status !== 'ok') {
        return (
            <div className={cx(CONTAINER, 'flex flex-col gap-6 pb-16 pt-8 sm:pt-10')}>
                <h1 className="m-0 text-h2 text-ink sm:text-h1">{h.greeting(viewer.firstName)}</h1>
                <div className={PANEL}>
                    <ErrorState title={h.loadError} message={h.loadErrorMessage} onRetry={retry} retryLabel={h.retry} />
                </div>
            </div>
        );
    }
    if (data.kind === 'new') return <NewLearner viewer={viewer} data={data} />;

    return (
        <div className={cx(CONTAINER, 'flex flex-col gap-10 pb-16 pt-8 sm:gap-12 sm:pb-[88px] sm:pt-10')}>
            <div className="flex flex-col gap-6">
                <h1 className="m-0 text-h2 text-ink sm:text-h1">{h.greeting(viewer.firstName)}</h1>
                <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
                    <Section source={data.hero} skeleton={<HeroSkeleton />}>
                        {(hero, state) => <ContinueHero hero={hero} {...state} />}
                    </Section>
                    <Section source={data.weekly} skeleton={<WeeklySkeleton />}>
                        {(weekly, state) => <WeeklyCard weekly={weekly} {...state} />}
                    </Section>
                </div>
            </div>
            <Section source={data.path} skeleton={<PathSkeleton />}>
                {(path, state) => <PathPanel path={path} {...state} />}
            </Section>
            <LearningCards cards={data.learning} />
            <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
                <Section source={data.tasks} skeleton={<ListPanelSkeleton rows={4} />}>
                    {(tasks, state) => <TasksPanel tasks={tasks} {...state} />}
                </Section>
                <Section source={data.certificates} skeleton={<ListPanelSkeleton rows={2} />}>
                    {(certificates, state) => <CertificatesPanel certificates={certificates || []} recipientName={viewer.fullName} {...state} />}
                </Section>
            </div>
            <Section source={data.recommendations} skeleton={<CardsSkeleton />}>
                {(items, state) => <Recommendations items={items || []} {...state} />}
            </Section>
        </div>
    );
}
