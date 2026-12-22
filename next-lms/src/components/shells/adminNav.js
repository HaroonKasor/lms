// Admin sidebar, one source of truth.
//
// Order and grouping follow the company product's admin menu (owner request,
// 2026-11-14): a flat list of top-level rows, each either a page or a group
// that opens and closes. Our labels stay the Figma Thai copy; where a feature
// exists only here it sits where it fits best:
//   แดชบอร์ด · ผู้ใช้และกลุ่ม ▸ · การจัดการสื่อ ▸ · จัดการคอร์ส ▸ · จัดการผู้เรียน ▸ ·
//   รายงาน ▸ · AI และแชต ▸ · หนังสืออิเล็กทรอนิกส์ · ระบบ ▸
// Report sub-items start with "รายงาน…" (approved v2 decision). The audit log
// sits at the end of รายงาน, as in the product's report menu.
//
// `roles` only hides items the user cannot use; the proxy and the API decide
// access. INSTRUCTOR entries mirror INSTRUCTOR_ADMIN_ALLOW_PREFIXES in
// src/proxy.js (plus the media pages, see the 0d report; media-categories is
// ADMIN_ONLY since 4d).
//
// Page:  { key, label, href, icon, roles }
// Group: { key, label, icon, roles, children: [{ key, label, href, roles }] }

import { BookOpen, Bot, ChartColumn, GraduationCap, LayoutDashboard, Settings, UserPlus, Users, Video } from 'lucide-react';

export const ADMIN = 'ADMIN';
export const INSTRUCTOR = 'INSTRUCTOR';
const STAFF = [ADMIN, INSTRUCTOR];
const ADMIN_ONLY = [ADMIN];

const base = '/admin-dashboard';

export const adminNav = [
    { key: 'dashboard', label: 'แดชบอร์ด', href: base, icon: LayoutDashboard, roles: STAFF },
    {
        key: 'people',
        label: 'ผู้ใช้และกลุ่ม',
        icon: Users,
        roles: ADMIN_ONLY,
        children: [
            { key: 'groups', label: 'กลุ่ม', href: `${base}/group`, roles: ADMIN_ONLY },
            { key: 'users', label: 'ผู้ใช้', href: `${base}/manage-user/users`, roles: ADMIN_ONLY },
        ],
    },
    {
        key: 'media',
        label: 'การจัดการสื่อ',
        icon: Video,
        roles: STAFF,
        children: [
            { key: 'media-categories', label: 'หมวดหมู่สื่อ', href: `${base}/media/categories`, roles: ADMIN_ONLY },
            { key: 'media-items', label: 'สื่อ', href: `${base}/media`, roles: STAFF },
            { key: 'media-transcripts', label: 'ถอดข้อความ', href: `${base}/media/transcripts`, roles: STAFF },
            { key: 'media-courses', label: 'คอร์สสื่อ', href: `${base}/media/courses`, roles: STAFF },
        ],
    },
    {
        key: 'courses',
        label: 'จัดการคอร์ส',
        icon: GraduationCap,
        roles: STAFF,
        children: [
            { key: 'course-categories', label: 'หมวดหมู่คอร์ส', href: `${base}/learn/category`, roles: STAFF },
            { key: 'courses', label: 'คอร์ส', href: `${base}/learn/course`, roles: STAFF },
            // Product: the assessment bank is entered from the learning area, after the courses.
            { key: 'question-bank', label: 'คลังข้อสอบ', href: `${base}/question-bank`, roles: STAFF },
            { key: 'builder', label: 'สร้างบทเรียน', href: `${base}/builder`, roles: STAFF },
            { key: 'questionnaires', label: 'แบบสอบถาม', href: `${base}/learn/questionnaire`, roles: ADMIN_ONLY },
            { key: 'certificate-templates', label: 'แม่แบบใบประกาศ', href: `${base}/learn/certificate-template`, roles: ADMIN_ONLY },
        ],
    },
    {
        key: 'learners',
        label: 'จัดการผู้เรียน',
        icon: UserPlus,
        roles: STAFF,
        children: [
            { key: 'enrollment', label: 'ลงทะเบียน', href: `${base}/learn/enrollment`, roles: ADMIN_ONLY },
            { key: 'batch-enrollment', label: 'ลงทะเบียนแบบกลุ่ม', href: `${base}/learn/batch-enrollment`, roles: ADMIN_ONLY },
            { key: 'learner-status', label: 'สถานะผู้เรียน', href: `${base}/learn/learner-status`, roles: STAFF },
            { key: 'certificate-requests', label: 'คำขอใบประกาศ', href: `${base}/learn/certificate-request`, roles: ADMIN_ONLY },
        ],
    },
    {
        key: 'reports',
        label: 'รายงาน',
        icon: ChartColumn,
        roles: STAFF,
        children: [
            { key: 'report-learner-status', label: 'รายงานสถานะผู้เรียน', href: `${base}/report/learner-status`, roles: STAFF },
            { key: 'report-exam-score', label: 'รายงานคะแนนสอบ', href: `${base}/report/examination-score`, roles: STAFF },
            { key: 'report-attempts', label: 'รายงานประวัติการทำแบบทดสอบ', href: `${base}/report/attempt-report`, roles: STAFF },
            { key: 'report-certificates', label: 'รายงานใบประกาศ', href: `${base}/report/certificate-report`, roles: STAFF },
            { key: 'report-lrs', label: 'รายงาน xAPI (LRS)', href: `${base}/report/lrs-viewer`, roles: ADMIN_ONLY },
            { key: 'audit-log', label: 'บันทึกการใช้งาน', href: `${base}/report/audit-log`, roles: ADMIN_ONLY },
        ],
    },
    {
        key: 'ai',
        label: 'AI และแชต',
        icon: Bot,
        roles: ADMIN_ONLY,
        children: [
            { key: 'chat-analytics', label: 'วิเคราะห์แชต', href: `${base}/report/chat-analytics`, roles: ADMIN_ONLY },
            { key: 'chat-kb', label: 'คลังความรู้แชตบอท', href: `${base}/report/chat-kb`, roles: ADMIN_ONLY },
            { key: 'ai-feedback', label: 'ฟีดแบ็ก AI', href: `${base}/report/ai-feedback`, roles: ADMIN_ONLY },
            { key: 'ai-weekly', label: 'สรุป AI รายสัปดาห์', href: `${base}/report/ai-insight-weekly`, roles: ADMIN_ONLY },
        ],
    },
    { key: 'e-publication', label: 'หนังสืออิเล็กทรอนิกส์', href: `${base}/e-publication`, icon: BookOpen, roles: STAFF },
    {
        key: 'system',
        label: 'ระบบ',
        icon: Settings,
        roles: ADMIN_ONLY,
        children: [
            { key: 'cookie-consent', label: 'การยินยอมคุกกี้', href: `${base}/report/cookie-consent`, roles: ADMIN_ONLY },
            { key: 'connection', label: 'การเชื่อมต่อ', href: `${base}/connection`, roles: ADMIN_ONLY },
        ],
    },
];

/** Session role ("admin" | "instructor" | ...) → nav role constant. */
export function navRoleOf(user) {
    const role = String(user?.role || '').toUpperCase();
    return role === ADMIN || role === INSTRUCTOR ? role : null;
}

/** Keep only what `role` may see: pages by their roles, groups only when at least one child stays. */
export function filterNavForRole(nav, role) {
    if (!role) return [];
    const allowed = (entry) => !entry.roles || entry.roles.includes(role);
    return nav
        .filter(allowed)
        .map((entry) => (entry.children ? { ...entry, children: entry.children.filter(allowed) } : entry))
        .filter((entry) => !entry.children || entry.children.length > 0);
}

/** Every link in the nav, flattened (for active-item lookup and tests). */
export function flattenNav(nav) {
    return nav.flatMap((entry) => (entry.children ? entry.children : [entry]));
}

/** The best matching href for a pathname (longest prefix wins; the dashboard matches exactly). */
export function activeHrefFor(nav, pathname) {
    const path = String(pathname || '').replace(/\/+$/, '') || '/';
    let best = null;
    for (const item of flattenNav(nav)) {
        const href = item.href;
        const exact = path === href;
        const prefix = href !== base && path.startsWith(`${href}/`);
        if ((exact || prefix) && (!best || href.length > best.length)) best = href;
    }
    return best;
}

/** Key of the group that holds `href`, or null. */
export function groupKeyFor(nav, href) {
    if (!href) return null;
    return nav.find((entry) => entry.children?.some((child) => child.href === href))?.key || null;
}
