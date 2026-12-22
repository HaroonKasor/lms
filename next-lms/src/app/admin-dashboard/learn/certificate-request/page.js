import { requireStaff } from '@/components/admin/common/requireStaff';
import CertificateRequests from '@/components/admin/certificates/CertificateRequests';
import { k } from '@/components/admin/certificates/strings';

// Phase 4c: certificate approval queue (Figma 501:60901). Admin only — the
// API refuses instructors (COURSE_FORBIDDEN) and the proxy does not list
// this prefix for them.

export const metadata = { title: k.metaTitle, robots: { index: false, follow: false } };

export default async function CertificateRequestPage() {
    const user = await requireStaff('/admin-dashboard/learn/certificate-request', ['admin']);
    return <CertificateRequests user={user} />;
}
