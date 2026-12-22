import { redirect } from 'next/navigation';
import ForcedChangeView from '@/components/auth/ForcedChangeView';
import { postAuthNext } from '@/components/auth/safeNext';
import { s } from '@/components/auth/strings';
import { getShellUser } from '@/components/catalog/shellUser';

// Forced password change. The proxy sends every must-change session here
// (src/proxy.js MUST_CHANGE_PASSWORD_PAGE) and blocks other pages and APIs,
// so this page sits outside the /profile (account) layout: the learner shell
// would call APIs that answer 403. Minimal chrome: logo + logout.
export const metadata = { title: `${s.forcedTitle} · GoSkillUp`, robots: { index: false, follow: false } };

const SELF = '/profile/change-password';
const first = (value) => (Array.isArray(value) ? value[0] : value);
const landing = (role) => (['admin', 'instructor'].includes(String(role || '').toLowerCase()) ? '/admin-dashboard' : '/dashboard');

export default async function ChangePasswordPage({ searchParams }) {
    const user = await getShellUser();
    if (!user) redirect(`/login?${new URLSearchParams({ next: SELF })}`);
    const query = (await searchParams) || {};
    const asked = postAuthNext(first(query.next));
    const next = asked && asked.split(/[?#]/)[0] !== SELF ? asked : landing(user.role);
    return <ForcedChangeView next={next} />;
}
