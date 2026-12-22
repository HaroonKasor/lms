import { cookies } from 'next/headers';
import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import AuditLog from '@/components/admin/reports/AuditLog';
import { parseAuditQuery } from '@/components/admin/reports/query';
import { r } from '@/components/admin/reports/strings';
import { getCookieStoreSession } from '@/lib/server/auth';
import { canAccessAdminAudit } from '@/lib/server/admin-audit-access';

// Phase 5 E1 บันทึกการใช้งาน (Figma 334:25368). Admins the audit access rule
// allows (unchanged rule); anyone else sees the 403 card.
export const metadata = { title: r.metaTitle(r.auditTitle), robots: { index: false, follow: false } };

export default async function Page({ searchParams }) {
    const { user, allowed } = await requireAdminPage('/admin-dashboard/report/audit-log');
    if (!allowed) return <ForbiddenPage user={user} />;
    const session = await getCookieStoreSession(await cookies());
    if (!canAccessAdminAudit(session)) return <ForbiddenPage user={user} />;
    return <AuditLog user={user} initial={parseAuditQuery((await searchParams) || {})} />;
}
