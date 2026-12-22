'use client';

import { useState } from 'react';
import { BookOpen } from 'lucide-react';
import { Breadcrumb, CourseCard, EmptyState, initialsOf } from '@/components/ui';
import { cx } from '@/components/ui/cx';
import { CONTAINER } from '@/components/catalog/layoutClasses';
import { s } from './strings';

/** 128px round avatar (B9.1): the photo when it loads, otherwise initials on blue/100. */
function BigAvatar({ name, src }) {
    const [failed, setFailed] = useState(false);
    return (
        <span aria-hidden="true" className="inline-flex size-24 shrink-0 items-center justify-center overflow-hidden rounded-pill bg-brand-tint text-[32px] font-semibold text-brand-strong sm:size-32 sm:text-[40px]">
            {src && !failed ? <img src={src} alt="" className="size-full object-cover" onError={() => setFailed(true)} /> : initialsOf(name)}
        </span>
    );
}

/** B9.1 public instructor profile (447:14441). No rating: the API has none. */
export default function InstructorProfile({ profile }) {
    return (
        <div className="flex flex-col">
            <section aria-labelledby="instructor-name" className={cx(CONTAINER, 'flex flex-col gap-6 pb-12 pt-5 sm:pb-14')}>
                <Breadcrumb items={[{ href: '/search?type=instructors', label: s.breadcrumb }, { label: profile.name }]} includesCurrent />
                <div className="flex flex-col gap-6 sm:flex-row sm:gap-10">
                    <BigAvatar name={profile.name} src={profile.avatar} />
                    <div className="flex min-w-0 flex-1 flex-col gap-4">
                        <div className="flex flex-col gap-2">
                            <h1 id="instructor-name" className="m-0 break-words text-h2 text-ink sm:text-h1">
                                {profile.name}
                            </h1>
                            {profile.headline ? <p className="m-0 text-body-lg text-ink-2">{profile.headline}</p> : null}
                        </div>
                        {profile.expertise.length ? (
                            <ul aria-label={s.expertise} className="m-0 flex list-none flex-wrap gap-2 p-0">
                                {profile.expertise.map((item) => (
                                    <li key={item} className="inline-flex rounded-pill bg-muted px-2.5 py-0.5 text-caption font-medium text-ink-2">
                                        {item}
                                    </li>
                                ))}
                            </ul>
                        ) : null}
                        <dl aria-label={s.stats} className="m-0 flex flex-wrap items-center gap-y-3 border-y border-line-subtle py-4">
                            <Stat value={profile.courseCount} label={s.courses} />
                            <span aria-hidden="true" className="mx-6 h-9 w-px bg-line-subtle sm:mx-10" />
                            <Stat value={profile.learnerCount} label={s.learners} />
                        </dl>
                        {profile.bio ? <p className="m-0 whitespace-pre-line break-words text-body-lg text-ink">{profile.bio}</p> : null}
                    </div>
                </div>
            </section>

            <section aria-labelledby="instructor-courses" className="border-t border-line-subtle py-10 sm:py-14">
                <div className={cx(CONTAINER, 'flex flex-col gap-7')}>
                    <div className="flex items-baseline justify-between gap-4">
                        <h2 id="instructor-courses" className="m-0 text-h2 text-ink">
                            {s.coursesTitle}
                        </h2>
                        <p className="m-0 text-body-sm text-ink-2 tabular-nums">{s.courseCount(profile.courses.length)}</p>
                    </div>
                    {profile.courses.length ? (
                        <ul className="m-0 grid list-none grid-cols-1 gap-7 p-0 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                            {profile.courses.map((course) => (
                                <li key={course.id} className="min-w-0">
                                    <CourseCard course={course} className="h-full" />
                                </li>
                            ))}
                        </ul>
                    ) : (
                        <EmptyState icon={BookOpen} title={s.noCourses} className="rounded-control border border-line py-12" />
                    )}
                </div>
            </section>
        </div>
    );
}

function Stat({ value, label }) {
    return (
        <div className="flex items-baseline gap-2">
            <dt className="sr-only">{label}</dt>
            <dd className="m-0 flex items-baseline gap-2">
                <span className="text-h2 text-ink tabular-nums">{Number(value || 0).toLocaleString('th-TH')}</span>
                <span aria-hidden="true" className="text-body-sm text-ink-2">
                    {label}
                </span>
            </dd>
        </div>
    );
}
