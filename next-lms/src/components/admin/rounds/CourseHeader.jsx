import { TypeBadge, CourseStatusPill } from '@/components/admin/courses/badges';
import { courseStatus } from '@/components/admin/courses/rows';
import { Skeleton } from '@/components/ui';

/** The course (or round) strip under the page title (Figma "SAF-001 · ชื่อคอร์ส · สื่อ · เปิดใช้งาน"). */
export default function CourseHeader({ code, title, type, course, showStatus = true, loading = false }) {
    if (loading) {
        return (
            <div className="flex min-h-14 items-center gap-3 rounded-card border border-line bg-surface px-5 py-3 shadow-elev-xs" aria-hidden="true">
                <Skeleton width={80} />
                <Skeleton width={220} />
            </div>
        );
    }
    return (
        <div className="flex min-h-14 flex-wrap items-center gap-x-4 gap-y-2 rounded-card border border-line bg-surface px-5 py-3 shadow-elev-xs">
            <span className="text-body text-ink-2 [overflow-wrap:anywhere]">{code}</span>
            <span className="min-w-0 text-body font-semibold text-ink [overflow-wrap:anywhere]">{title}</span>
            <TypeBadge type={type} />
            {showStatus && course ? <CourseStatusPill status={courseStatus(course)} /> : null}
        </div>
    );
}
