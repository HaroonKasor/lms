import CatalogShell from '@/components/catalog/CatalogShell';
import { requireLearner } from '@/components/catalog/shellUser';
import NotificationsView from '@/components/notifications/NotificationsView';
import { n } from '@/components/notifications/strings';

// L4.1 / L4.2 / L4.3 notifications (Figma 282:891, 282:1020, 375:1883).
// Signed-in learners only; GET/PATCH /api/notifications.

export const metadata = { title: n.metaTitle, robots: { index: false, follow: false } };

export default async function NotificationsPage() {
    const user = await requireLearner('/notifications');
    return (
        <CatalogShell user={user} activeHref={null}>
            <NotificationsView />
        </CatalogShell>
    );
}
