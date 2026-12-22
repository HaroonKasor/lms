import PublicShell from '@/components/shells/PublicShell';
import { getHeaderUser } from '@/components/shells/headerUser';
import LegalPage from '@/components/legal/LegalPage';
import { privacy } from '@/components/legal/content';

export const metadata = {
    title: `${privacy.title} · GoSkillUp`,
    description: privacy.metaDescription,
    alternates: { canonical: '/privacy' },
};

export default async function Page() {
    return (
        <PublicShell user={await getHeaderUser()} activeHref={null}>
            <LegalPage doc={privacy} />
        </PublicShell>
    );
}
