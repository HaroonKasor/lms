import PublicShell from '@/components/shells/PublicShell';
import { getHeaderUser } from '@/components/shells/headerUser';
import LegalPage from '@/components/legal/LegalPage';
import { terms } from '@/components/legal/content';

export const metadata = {
    title: `${terms.title} · GoSkillUp`,
    description: terms.metaDescription,
    alternates: { canonical: '/terms' },
};

export default async function Page() {
    return (
        <PublicShell user={await getHeaderUser()} activeHref={null}>
            <LegalPage doc={terms} />
        </PublicShell>
    );
}
