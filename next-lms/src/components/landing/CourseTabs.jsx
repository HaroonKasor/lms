'use client';

import { CourseCard, Tab, TabList, TabPanel, Tabs, cx } from '@/components/ui';
import { landingStrings } from './strings';

const c = landingStrings.courses;

/**
 * Category tabs + course grid of "คอร์สเรียนฟรี" (Figma 404:11314 / 404:11327).
 * `tabs` comes from the server: [{ id: 'all', courses }, { id, name, courses }…].
 */
export default function CourseTabs({ tabs }) {
    return (
        <Tabs defaultValue="all" label={c.tabsLabel} className="flex flex-col gap-6">
            <TabList>
                {tabs.map((tab) => (
                    <Tab key={tab.id} value={tab.id}>
                        {tab.id === 'all' ? c.all : tab.name}
                    </Tab>
                ))}
            </TabList>
            {tabs.map((tab) => (
                <TabPanel key={tab.id} value={tab.id} className="outline-none">
                    <CourseGrid courses={tab.courses} />
                </TabPanel>
            ))}
        </Tabs>
    );
}

export function CourseGrid({ courses }) {
    return (
        <ul className="m-0 grid list-none grid-cols-1 gap-6 p-0 sm:grid-cols-2 lg:grid-cols-4">
            {courses.map((course, index) => (
                <li key={course.id} className={cx('flex min-w-0', index >= 4 && 'max-sm:hidden')}>
                    {/* Phones show the first four; "ดูคอร์สทั้งหมด" leads to the rest. */}
                    <CourseCard course={course} priority={index < 4} className="w-full" />
                </li>
            ))}
        </ul>
    );
}
