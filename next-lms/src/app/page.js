import { cookies } from 'next/headers';
import LandingPage from '@/components/landing/LandingPage';
import { landingStrings } from '@/components/landing/strings';
import { getCookieStoreSession } from '@/lib/server/auth';

const m = landingStrings.meta;

export const metadata = {
    title: m.title,
    description: m.description,
    alternates: { canonical: '/' },
    openGraph: {
        type: 'website',
        locale: 'th_TH',
        siteName: m.siteName,
        title: m.ogTitle,
        description: m.description,
        url: '/',
        images: [{ url: '/landing/certificate-3d.png', width: 600, height: 430, alt: m.ogTitle }],
    },
};

/** Header account menu only (UX, never an access check). Any failure → logged-out header. */
async function headerUser() {
    try {
        const session = await getCookieStoreSession(await cookies());
        return session ? { username: session.user?.username || '', role: session.role } : null;
    } catch {
        return null;
    }
}

export default async function Home() {
    return <LandingPage user={await headerUser()} />;
}
