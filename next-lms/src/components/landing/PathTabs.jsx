'use client';

import Image from 'next/image';
import Link from 'next/link';
import { Clock } from 'lucide-react';
import { Tab, TabList, TabPanel, Tabs, buttonClasses, cx } from '@/components/ui';
import Cover from '@/components/ui/Cover';
import { colorTransition, focusRing } from '@/components/ui/cx';
import { LEVEL_LABELS, formatMinutes } from '@/components/ui/format';
import { DotRow } from './parts';
import { landingStrings } from './strings';

const t = landingStrings.paths;

/**
 * "เส้นทางการเรียนรู้" tabs + timeline (Figma 413:12596; tab 2 variant 413:12726).
 * `paths` comes from the server (buildPathViews): real published paths.
 */
export default function PathTabs({ paths }) {
    return (
        <Tabs defaultValue={String(paths[0].id)} variant="segment" size="lg" label={t.tabsLabel} className="flex flex-col gap-5">
            <TabList className="self-start">
                {paths.map((path) => (
                    <Tab key={path.id} value={String(path.id)}>
                        {path.title}
                    </Tab>
                ))}
            </TabList>
            {paths.map((path) => (
                <TabPanel key={path.id} value={String(path.id)} className="outline-none">
                    <PathPanel path={path} />
                </TabPanel>
            ))}
        </Tabs>
    );
}

function PathPanel({ path }) {
    const slots = path.courses.length + (path.hasCertificate ? 1 : 0);
    return (
        <div className="flex flex-col gap-7 rounded-control border border-line bg-surface p-5 sm:p-8">
            <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <h3 className="m-0 text-h3 text-ink sm:text-h2">{path.title}</h3>
                    <p className="m-0 text-body text-ink-2 tabular-nums">{t.meta(path.courses.length, formatMinutes(path.totalMinutes), LEVEL_LABELS[path.level])}</p>
                </div>
                <Link href={`/paths/${path.id}`} className={cx(buttonClasses({ variant: 'primary', size: 'lg', pill: true }), 'self-start sm:self-auto')}>
                    {t.start}
                </Link>
            </div>
            {/* Slots keep their width; a long path scrolls inside the panel, never the page.
                The relative scroller also contains the sr-only step labels. */}
            <div className="relative -mx-5 overflow-x-auto px-5 pb-1 sm:-mx-8 sm:px-8">
                <ol className="m-0 grid list-none gap-4 p-0" style={{ gridTemplateColumns: `repeat(${slots}, minmax(176px, 1fr))` }}>
                    {path.courses.map((course, index) => (
                        <li key={course.id} className="flex min-w-0 flex-col gap-3.5">
                            <DotRow index={index} count={slots} />
                            <Link
                                href={`/courses/${course.id}`}
                                className={cx('group flex flex-1 flex-col overflow-hidden rounded-control-sm border border-line bg-surface', colorTransition, focusRing, 'ui-hover:border-line-strong')}
                            >
                                <Cover src={course.coverUrl} sizes="(max-width: 640px) 60vw, 220px" className="h-[120px] w-full shrink-0" />
                                <span className="flex flex-col gap-2 px-3 pb-3.5 pt-3">
                                    <span className="line-clamp-2 min-h-11 text-body font-medium text-ink group-hover:text-brand-strong">
                                        <span className="sr-only">{t.step(index + 1)}: </span>
                                        {course.title}
                                    </span>
                                    {formatMinutes(course.estimatedMinutes) ? (
                                        <span className="inline-flex items-center gap-1.5 text-caption text-ink-2">
                                            <Clock aria-hidden="true" size={14} />
                                            {formatMinutes(course.estimatedMinutes)}
                                        </span>
                                    ) : null}
                                </span>
                            </Link>
                        </li>
                    ))}
                    {path.hasCertificate ? (
                        <li className="flex min-w-0 flex-col gap-3.5">
                            <DotRow index={slots - 1} count={slots} certificate />
                            <div className="flex flex-1 flex-col overflow-hidden rounded-control-sm border border-line bg-surface">
                                <div className="flex h-[120px] shrink-0 items-center justify-center overflow-hidden bg-brand-soft">
                                    <Image src="/landing/certificate-cover.png" alt="" width={212} height={120} className="h-[120px] w-auto max-w-none" />
                                </div>
                                <div className="flex flex-col gap-2 px-3 pb-3.5 pt-3">
                                    <span className="text-body font-medium text-ink">{t.certificate}</span>
                                    <span className="text-caption text-ink-2">{t.certificateNote}</span>
                                </div>
                            </div>
                        </li>
                    ) : null}
                </ol>
            </div>
        </div>
    );
}
