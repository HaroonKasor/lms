import { requireStaff } from '@/components/admin/common/requireStaff';
import AdminDashboard from '@/components/admin/dashboard/AdminDashboard';
import InstructorDashboard from '@/components/admin/dashboard/InstructorDashboard';
import { parseRange } from '@/components/admin/dashboard/model';
import { d } from '@/components/admin/dashboard/strings';

// Phase 4f: the admin home (Figma admin v2 V2.1 530:61104) and, for
// instructors, their own home (I1 349:32685). Data: /api/admin/dashboard
// (scoped for instructors on the server) plus the admin-only widgets.
export const metadata = { title: d.metaTitle, robots: { index: false, follow: false } };

export default async function AdminDashboardPage({ searchParams }) {
    const user = await requireStaff('/admin-dashboard');
    const range = parseRange((await searchParams)?.range);
    if (String(user.role || '').toLowerCase() === 'admin') return <AdminDashboard user={user} initialRange={range} />;
    return <InstructorDashboard user={user} initialRange={range} />;
}
