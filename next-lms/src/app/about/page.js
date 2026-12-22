import PublicShell from '@/components/shells/PublicShell';
import { getHeaderUser } from '@/components/shells/headerUser';
import AboutPage from '@/components/about/AboutPage';
import { aboutStrings as a } from '@/components/about/strings';

export const metadata = {
    title: a.metaTitle,
    description: a.metaDescription,
    alternates: { canonical: '/about' },
};

export default async function About() {
    return (
        <PublicShell user={await getHeaderUser()} activeHref={null}>
            <AboutPage />
        </PublicShell>
    );
}
