import LoginView from '@/components/auth/LoginView';
import { postAuthNext } from '@/components/auth/safeNext';
import { s } from '@/components/auth/strings';

// B7.1 login (Figma 440:13177 + slides 457:14302, 457:14480); B7.7 when the
// idle guard sends ?timeout=1 (460:14933). Public. `next` is validated here
// and again in the view; anything off-site is dropped.
export const metadata = {
    title: `${s.loginTitle} · GoSkillUp`,
    robots: { index: false, follow: false },
};

const first = (value) => (Array.isArray(value) ? value[0] : value);

export default async function LoginPage({ searchParams }) {
    const query = (await searchParams) || {};
    return (
        <LoginView
            next={postAuthNext(first(query.next)) || ''}
            timeout={first(query.timeout) === '1'}
            googleError={/^google_[a-z_]{1,40}$/.test(String(first(query.error) || '')) ? first(query.error) : ''}
            loggedOut={first(query.loggedOut) === '1'}
        />
    );
}
