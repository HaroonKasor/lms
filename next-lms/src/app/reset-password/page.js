import { ResetView } from '@/components/auth/PasswordViews';
import { s } from '@/components/auth/strings';

// B8.6 set a new password → B8.9 done (Figma 459:14531, 459:14774). Public.
// The reset token is in the URL, so this page sends no Referer anywhere.
export const metadata = {
    title: `${s.resetTitle} · GoSkillUp`,
    robots: { index: false, follow: false },
    referrer: 'no-referrer',
};

const first = (value) => (Array.isArray(value) ? value[0] : value);

export default async function ResetPasswordPage({ searchParams }) {
    const query = (await searchParams) || {};
    const raw = String(first(query.token) || '').trim();
    const token = /^[A-Za-z0-9_-]{16,256}$/.test(raw) ? raw : '';
    return <ResetView token={token} />;
}
