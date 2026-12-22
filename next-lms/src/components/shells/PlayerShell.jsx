'use client';

import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { ProgressBar, Tab, TabList, TabPanel, Tabs, buttonClasses, cx } from '@/components/ui';
import { SkipLink } from './parts';
import { s } from './strings';

/**
 * Course player (Figma 184:2823 / 158:6537): 56px top bar with back,
 * mark, course title and "7/12 คลิป ▬▬ 58%"; the lesson area on the left and a
 * 400px side panel with tabs (บทเรียน · ข้อความ · ถาม AI) on the right.
 * Under 1024px the panel stacks below the lesson.
 *
 * panelTabs: [{ value, label, content }]
 * progressUnit: 'clip' (default) or 'page' picks the unit of the header count.
 * tab / onTabChange (optional): control the selected panel tab; without them
 * the tabs manage themselves from defaultTab, as before.
 */
export default function PlayerShell({ backHref, title, progress, progressUnit = 'clip', panelTabs = [], defaultTab, tab, onTabChange, children }) {
    const total = Number(progress?.total) || 0;
    const done = Number(progress?.done) || 0;
    const pct = Math.round(progress?.percent ?? (total ? (done / total) * 100 : 0));

    return (
        <div className="flex min-h-[calc(100dvh-var(--cookie-bar-space,0px))] flex-col bg-surface font-brand text-ink lg:h-[calc(100dvh-var(--cookie-bar-space,0px))]">
            <SkipLink />
            <header className="flex h-16 shrink-0 items-center gap-3 border-b border-line bg-surface px-3 sm:px-6">
                <Link href={backHref} aria-label={s.back} className={buttonClasses({ variant: 'ghost', iconOnly: true })}>
                    <ArrowLeft aria-hidden="true" size={20} />
                </Link>
                <img src="/brand/gsu-mark.svg" alt="" width={28} height={28} className="hidden shrink-0 sm:block" />
                <span aria-hidden="true" className="hidden h-6 w-px bg-line sm:block" />
                <h1 className="m-0 min-w-0 flex-1 truncate text-body-lg font-medium text-ink">{title}</h1>
                {total ? (
                    <div className="hidden shrink-0 items-center gap-3 whitespace-nowrap md:flex">
                        <span className="text-body-sm text-ink-2 tabular-nums">{progressUnit === 'page' ? s.pagesProgress(done, total) : s.lessonsProgress(done, total)}</span>
                        <ProgressBar value={pct} label={s.courseProgress} className="w-32" />
                        <span className="text-body-sm font-semibold text-ink tabular-nums">{pct}%</span>
                    </div>
                ) : null}
                {total ? <span className="shrink-0 whitespace-nowrap text-body-sm font-semibold text-ink tabular-nums md:hidden">{pct}%</span> : null}
            </header>

            <div className="flex min-h-0 flex-1 flex-col lg:flex-row">
                <main id="main" tabIndex={-1} className="min-w-0 flex-1 overflow-y-auto max-lg:flex-none bg-canvas p-4 outline-none sm:p-6">
                    {children}
                </main>
                {panelTabs.length ? (
                    <aside aria-label={s.panel} className="flex min-h-0 flex-col border-t border-line bg-surface lg:w-[400px] lg:shrink-0 lg:border-l lg:border-t-0">
                        <Tabs
                            {...(tab !== undefined ? { value: tab } : { defaultValue: defaultTab || panelTabs[0].value })}
                            onValueChange={onTabChange}
                            label={s.panel} className="flex min-h-0 flex-1 flex-col">
                            <TabList className="shrink-0 [&>button]:flex-1">
                                {panelTabs.map((tab) => (
                                    <Tab key={tab.value} value={tab.value}>
                                        {tab.label}
                                    </Tab>
                                ))}
                            </TabList>
                            {panelTabs.map((tab) => (
                                <TabPanel key={tab.value} value={tab.value} className={cx('min-h-0 flex-1 overflow-y-auto p-4')}>
                                    {tab.content}
                                </TabPanel>
                            ))}
                        </Tabs>
                    </aside>
                ) : null}
            </div>
        </div>
    );
}
