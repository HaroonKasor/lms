import { Suspense } from 'react';
import { requireAdminPage } from '@/components/admin/permissions/adminPage';
import ForbiddenPage from '@/components/admin/permissions/ForbiddenPage';
import TemplatesAdmin from '@/components/admin/certificate-templates/TemplatesAdmin';
import { c } from '@/components/admin/certificate-templates/strings';

// Phase 4f: certificate templates — list, editor (canvas + positions), PDF
// preview (Figma row 395:37727). Admin only (the API is admin-only).
export const metadata = { title: c.metaTitle, robots: { index: false, follow: false } };

export default async function AdminCertificateTemplatesPage() {
    const { user, allowed } = await requireAdminPage('/admin-dashboard/learn/certificate-template');
    if (!allowed) return <ForbiddenPage user={user} />;
    return (
        <Suspense fallback={null}>
            <TemplatesAdmin user={user} />
        </Suspense>
    );
}
