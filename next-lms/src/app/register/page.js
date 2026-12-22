import RegisterView from '@/components/auth/RegisterView';
import { postAuthNext } from '@/components/auth/safeNext';
import { s } from '@/components/auth/strings';

// B7.3 register (Figma 441:13366). Public. Success continues at /verify-email (B7.5).
export const metadata = {
    title: `${s.registerTitle} · GoSkillUp`,
    robots: { index: false, follow: false },
};

const first = (value) => (Array.isArray(value) ? value[0] : value);

export default async function RegisterPage({ searchParams }) {
    const query = (await searchParams) || {};
    return <RegisterView next={postAuthNext(first(query.next)) || ''} />;
}
