'use client';

import { GraduationCap, Trash2, TriangleAlert, Undo2 } from 'lucide-react';
import { Button, Modal } from '@/components/ui';
import { lp } from './strings';

const text = (value, max = 255) => String(value ?? '').slice(0, max);

/**
 * usage[] ({courseId, courseTitle, sectionId, sectionTitle, active}) → one row
 * per course with the section titles that bind it. `activeOnly` keeps the
 * sections that block an unpublish (an active section). Pure.
 */
export function usageCourses(usage, { activeOnly = false } = {}) {
    const byCourse = new Map();
    for (const row of Array.isArray(usage) ? usage : []) {
        const courseId = Number(row?.courseId);
        if (!Number.isSafeInteger(courseId) || courseId <= 0) continue;
        if (activeOnly && row.active !== true) continue;
        const entry = byCourse.get(courseId) || { courseId, courseTitle: text(row.courseTitle), sections: [] };
        const section = text(row.sectionTitle).trim();
        if (section && !entry.sections.includes(section)) entry.sections.push(section);
        byCourse.set(courseId, entry);
    }
    return [...byCourse.values()];
}

/**
 * P3.5 (Figma 344:30563): the package is still used by course sections, so it
 * cannot be deleted (or unpublished: `mode="unpublish"`, active sections
 * only). Lists the courses with the sections that use it. One button: close.
 */
export default function UsageBlocked({ open, mode = 'delete', title, usage, onClose }) {
    const courses = usageCourses(usage, { activeOnly: mode === 'unpublish' });
    const n = courses.length;
    const unpublish = mode === 'unpublish';
    return (
        <Modal
            open={open}
            onClose={onClose}
            title={unpublish ? lp.unpublishBlockedTitle(n) : lp.blockedTitle(n)}
            tone="danger"
            icon={unpublish ? Undo2 : Trash2}
            size="md"
            footer={
                <Button variant="secondary" onClick={onClose}>
                    {lp.close}
                </Button>
            }
        >
            <div className="flex flex-col gap-4">
                <dl className="m-0 grid grid-cols-[minmax(auto,7rem)_minmax(0,1fr)] gap-3">
                    <dt className="text-body-sm text-ink-2">{lp.blockedLesson}</dt>
                    <dd className="m-0 min-w-0 break-words text-body font-medium text-ink">{title}</dd>
                </dl>
                <div className="flex flex-col gap-2">
                    <p className="m-0 text-caption font-medium text-ink-2">{lp.blockedCourses}</p>
                    <ul className="m-0 flex list-none flex-col gap-2 p-0">
                        {courses.map((course) => (
                            <li key={course.courseId} className="flex items-start gap-2 rounded-control bg-subtle px-3 py-2 text-body text-ink">
                                <GraduationCap aria-hidden="true" size={16} className="mt-[3px] shrink-0 text-ink-3" />
                                <span className="min-w-0 break-words">
                                    {course.courseTitle || lp.courseFallback(course.courseId)}
                                    {course.sections.length ? <span className="text-ink-3">{` · ${course.sections.join(' · ')}`}</span> : null}
                                </span>
                            </li>
                        ))}
                    </ul>
                </div>
                <div className="flex items-start gap-2.5 rounded-tag border border-danger-line bg-danger-soft p-3 text-body-sm text-ink">
                    <TriangleAlert aria-hidden="true" size={18} className="mt-px shrink-0 text-danger" />
                    <p className="m-0 min-w-0">{unpublish ? lp.unpublishBlockedWarning(n) : lp.blockedWarning(n)}</p>
                </div>
            </div>
        </Modal>
    );
}
