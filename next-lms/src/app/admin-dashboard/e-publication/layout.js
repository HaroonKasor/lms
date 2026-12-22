import { requireStaff } from '@/components/admin/common/requireStaff';

// Admins manage every book; instructors manage their own (createdById), which
// /api/admin/books enforces per row (docs/specs/phase6-books.md, Phase 6 gap 9).
export default async function EPublicationAdminLayout({ children }) {
    await requireStaff('/admin-dashboard/e-publication');
    return children;
}
