import CatalogShell from '@/components/catalog/CatalogShell';
import { requireLearner } from '@/components/catalog/shellUser';
import CertificatesView from '@/components/certificates/CertificatesView';
import { c } from '@/components/certificates/strings';

// B3.1 / B3.1b / B3.2 my certificates (Figma 476:15331, 476:15718, 476:16286).
// Signed-in learners only; the list comes from GET /api/certificates.

export const metadata = { title: c.metaTitle, robots: { index: false, follow: false } };

export default async function CertificatesPage() {
    const user = await requireLearner('/certificates');
    return (
        <CatalogShell user={user} activeHref="/certificates">
            <CertificatesView />
        </CatalogShell>
    );
}
