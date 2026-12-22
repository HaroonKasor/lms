import PublicShell from '@/components/shells/PublicShell';
import { getHeaderUser } from '@/components/shells/headerUser';
import ContactPage from '@/components/contact/ContactPage';
import { initialTopic, parseRef } from '@/components/contact/contactRules';
import { contactStrings as s } from '@/components/contact/strings';
import { callRoute } from '@/components/public/routeCall';
import { GET as getTopicsRoute } from '@/app/api/contact/topics/route';

export const metadata = {
    title: s.metaTitle,
    description: s.metaDescription,
    alternates: { canonical: '/contact' },
};

/**
 * B10.1–B10.3. Topics come from GET /api/contact/topics; `?topic=` preselects
 * one (organization from the footer, pdpa from the privacy page, technical
 * from the 500 page) and `?ref=ERR-…` is prefilled into the message.
 */
export default async function Contact({ searchParams }) {
    const { topic, ref } = await searchParams;
    const result = await callRoute(getTopicsRoute, '/api/contact/topics');
    const topics = (Array.isArray(result.data?.topics) ? result.data.topics : []).map(({ id, label }) => ({ id: String(id), label: String(label) }));
    const reference = parseRef(ref);
    return (
        <PublicShell user={await getHeaderUser()} activeHref={null}>
            <ContactPage topics={topics} defaultTopic={initialTopic(topics, typeof topic === 'string' ? topic : '', reference)} reference={reference} />
        </PublicShell>
    );
}
