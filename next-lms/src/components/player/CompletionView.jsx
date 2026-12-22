'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { ArrowRight, Award, ClipboardList, RotateCcw } from 'lucide-react';
import { CourseCard, StarsInput, StatusPill, buttonClasses, cx, formatThaiDate, useToast } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { apiFetch } from '@/lib/client/apiFetch';
import { formatWatched, nextSteps } from './completion';
import { s } from './strings';

/** Learner/StatTile (155:2257): label + value. */
function StatTile({ label, value }) {
    return (
        <div className="flex w-full flex-col gap-1 rounded-control-sm bg-subtle px-5 py-4 sm:w-[200px]">
            <p className="m-0 text-caption font-medium text-ink-2">{label}</p>
            <p className="m-0 text-h3 text-ink tabular-nums">{value}</p>
        </div>
    );
}

/**
 * The "ให้คะแนนคอร์สนี้" row: one tap saves a rating (POST, or PATCH when the
 * learner already rated). The comment is optional and written on the reviews page.
 */
function RatePrompt({ courseId, review }) {
    const toast = useToast();
    const router = useRouter();
    const [mine, setMine] = useState(review);
    const [saving, setSaving] = useState(false);

    const rate = async (rating) => {
        if (saving || rating === mine?.rating) return;
        const before = mine;
        setMine({ id: mine?.id ?? null, rating });
        setSaving(true);
        const result = mine?.id
            ? await apiFetch(`/api/course-reviews/${mine.id}`, { method: 'PATCH', body: { rating } })
            : await apiFetch('/api/course-reviews', { method: 'POST', body: { courseId, rating, comment: '' } });
        setSaving(false);
        if (!result.ok) {
            setMine(before);
            toast.error(result.error?.message);
            return;
        }
        const id = Number(result.data?.id ?? result.data?.item?.id ?? result.data?.review?.id ?? mine?.id) || null;
        setMine({ id, rating });
        toast.success(s.doneRated, { action: { label: s.doneWriteReview, onClick: () => router.push(`/courses/${courseId}/reviews`) } });
    };

    return (
        <div className="flex w-full flex-wrap items-center gap-4 rounded-control bg-subtle px-5 py-3.5">
            <p className="m-0 text-body font-medium text-ink">{s.doneRate}</p>
            <span className="min-w-0 flex-1" />
            <StarsInput value={mine?.rating || 0} onChange={rate} size={28} label={s.doneRate} disabled={saving} />
        </div>
    );
}

/**
 * B5.1 (160:426): finished-course card — badge, "เรียนจบแล้ว", title, the
 * summary tiles, next steps (certificate / questionnaire / review the clips),
 * the rating row — then free courses to take next.
 */
export default function CompletionView({ data }) {
    const { course, clips, completedAt, certificate, questionnaire, myReview, related } = data;
    const steps = nextSteps({ courseId: course.id, hasCertificate: course.hasCertificate, certificate, questionnaire });
    const reviewHref = course.isMedia ? `/courses/${course.id}/play` : `/courses/${course.id}/learn`;
    const tiles = [
        clips ? { label: s.doneClips, value: s.doneClipsValue(clips.done, clips.total) } : null,
        clips && clips.watchedSeconds > 0 ? { label: s.doneTime, value: formatWatched(clips.watchedSeconds) } : null,
        completedAt ? { label: s.doneDate, value: formatThaiDate(completedAt) } : null,
    ].filter((tile) => tile && tile.value);

    return (
        <div className="flex flex-col gap-12 bg-canvas px-4 py-8 sm:px-6 sm:py-12">
            <section className="mx-auto flex w-full max-w-[760px] flex-col items-center gap-6 rounded-control border border-line bg-surface px-5 py-8 sm:p-12">
                <span className="flex size-20 items-center justify-center rounded-pill border-[6px] border-brand-tint bg-brand-soft text-brand">
                    <Award aria-hidden="true" size={36} />
                </span>
                <div className="flex flex-col items-center gap-3 text-center">
                    <StatusPill tone="success">{s.doneStatus}</StatusPill>
                    <h1 className="m-0 break-words text-h1 text-ink max-sm:text-h2">{course.title}</h1>
                </div>
                {tiles.length ? (
                    <div className="flex w-full flex-wrap justify-center gap-4">
                        {tiles.map((tile) => (
                            <StatTile key={tile.label} label={tile.label} value={tile.value} />
                        ))}
                    </div>
                ) : null}
                <div className="flex w-full flex-wrap items-center justify-center gap-3 max-sm:flex-col max-sm:items-stretch">
                    {steps.primary?.kind === 'certificate' ? (
                        <Link href={steps.primary.href} className={buttonClasses({ size: 'lg', pill: true })}>
                            <Award aria-hidden="true" size={18} />
                            {s.doneViewCertificate}
                        </Link>
                    ) : null}
                    {steps.primary?.kind === 'questionnaire' ? (
                        <Link href={steps.primary.href} className={buttonClasses({ size: 'lg', pill: true })}>
                            <ClipboardList aria-hidden="true" size={18} />
                            {s.doneQuestionnaireForCertificate}
                        </Link>
                    ) : null}
                    <Link href={reviewHref} className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>
                        <RotateCcw aria-hidden="true" size={18} />
                        {s.doneReviewClips}
                    </Link>
                    {steps.questionnaireHref ? (
                        <Link href={steps.questionnaireHref} className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>
                            <ClipboardList aria-hidden="true" size={18} />
                            {s.doneQuestionnaire}
                        </Link>
                    ) : null}
                    {steps.showAllCertificates ? (
                        <Link
                            href="/certificates"
                            className={cx('relative inline-flex items-center justify-center gap-1.5 rounded-control-sm py-2 pl-3 text-body font-medium text-brand-strong ui-hover:text-ink', colorTransition, focusRing)}
                        >
                            {s.doneAllCertificates}
                            <ArrowRight aria-hidden="true" size={16} />
                        </Link>
                    ) : null}
                </div>
                <RatePrompt courseId={course.id} review={myReview} />
            </section>

            {related.length ? (
                <section aria-labelledby="done-related" className="mx-auto flex w-full max-w-[1200px] flex-col gap-5">
                    <h2 id="done-related" className="m-0 text-h3 text-ink">{s.doneRelated}</h2>
                    <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
                        {related.map((card) => (
                            <CourseCard key={card.id} course={card} />
                        ))}
                    </div>
                </section>
            ) : null}
        </div>
    );
}
