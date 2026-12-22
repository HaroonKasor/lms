import { redirect } from 'next/navigation';
import { CheckEmailView, VerifyProblemView } from '@/components/auth/VerifyViews';
import { s } from '@/components/auth/strings';

// /verify-email: B7.5 "check your email" with no status; the verify link's
// landing with ?status=ok → B7.6 welcome, expired / invalid → resend + help.
export const metadata = {
    title: `${s.checkEmailTitle} · GoSkillUp`,
    robots: { index: false, follow: false },
};

const first = (value) => (Array.isArray(value) ? value[0] : value);

export default async function VerifyEmailPage({ searchParams }) {
    const status = String(first((await searchParams)?.status) || '');
    if (status === 'ok') redirect('/welcome');
    if (status === 'expired' || status === 'invalid') return <VerifyProblemView status={status} />;
    return <CheckEmailView />;
}
