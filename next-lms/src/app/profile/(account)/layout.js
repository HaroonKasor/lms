import ProfileFrame from '@/components/profile/ProfileFrame';
import { loadUnreadCount, requireLearner } from '@/components/learner-home/session';
import { p } from '@/components/profile/strings';

// B9.x profile: signed-in only (requireLearner re-checks the session; the
// proxy also guards /profile). Every section reads and writes through the
// /api/me/* routes with the visitor's own cookie.
export const metadata = { title: p.metaTitle, robots: { index: false, follow: false } };

export default async function ProfileLayout({ children }) {
    const { viewer } = await requireLearner('/profile');
    const unreadCount = await loadUnreadCount();
    return (
        <ProfileFrame user={viewer} unreadCount={unreadCount}>
            {children}
        </ProfileFrame>
    );
}
