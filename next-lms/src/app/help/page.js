import PublicShell from '@/components/shells/PublicShell';
import { getHeaderUser } from '@/components/shells/headerUser';
import HomeFloatingChatbot from '@/components/ui/HomeFloatingChatbot';
import { HelpHomeView, HelpResultsView } from '@/components/help/HelpViews';
import { MAX_QUERY } from '@/components/help/searchConfig';
import { helpStrings as s } from '@/components/help/strings';

export const metadata = {
    title: s.metaTitle,
    description: s.metaDescription,
    alternates: { canonical: '/help' },
};

/** B13.1 home, or B13.3 / B13.3b results when ?q= is present (server-rendered, shareable). */
export default async function HelpPage({ searchParams }) {
    const { q: raw } = await searchParams;
    const q = typeof raw === 'string' ? raw.trim().slice(0, MAX_QUERY) : '';
    return (
        <PublicShell user={await getHeaderUser()} activeHref={null}>
            {q ? <HelpResultsView q={q} /> : <HelpHomeView />}
            <HomeFloatingChatbot launcher="fab" />
        </PublicShell>
    );
}
