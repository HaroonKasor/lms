import { Suspense } from 'react';
import { requireStaff } from '@/components/admin/common/requireStaff';
import CategoriesAdmin from '@/components/admin/courses/categories/CategoriesAdmin';
import { k } from '@/components/admin/courses/categories/strings';

// Phase 4b: course categories (Figma row 395:37564). Admins and instructors
// (the proxy allows both on this prefix; /api/categories authorises writes).

export const metadata = { title: k.metaTitle, robots: { index: false, follow: false } };

export default async function AdminCategoriesPage() {
    const user = await requireStaff('/admin-dashboard/learn/category');
    return (
        <Suspense fallback={null}>
            <CategoriesAdmin user={user} />
        </Suspense>
    );
}
