import { Suspense } from 'react';
import { requireStaff } from '@/components/admin/common/requireStaff';
import BooksAdmin from '@/components/admin/books/BooksAdmin';
import { eb } from '@/components/admin/books/strings';

// Phase 6 stage 3b: admin e-books — list, add / edit, publish, hide, bind
// courses, delete (Figma E1–E3). Replaces the old placeholder page. Staff page
// (adminNav + layout): admins see every book, instructors their own; the API
// scopes the list and authorises every row.
export const metadata = { title: eb.metaTitle, robots: { index: false, follow: false } };

export default async function AdminBooksPage() {
    const user = await requireStaff('/admin-dashboard/e-publication');
    return (
        <Suspense fallback={null}>
            <BooksAdmin user={user} />
        </Suspense>
    );
}
