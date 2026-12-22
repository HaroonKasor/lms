import { notFound } from 'next/navigation';
import CatalogShell from '@/components/catalog/CatalogShell';
import { requireLearner } from '@/components/catalog/shellUser';
import CertificateView from '@/components/certificates/CertificateView';
import { isCode } from '@/components/certificates/certUtils';
import { c } from '@/components/certificates/strings';

// B5.5 view / download (Figma 209:4061). Holder only: the render data API
// answers 403 for anyone else. ?print=1 is the PDF fallback (print dialog).

export const metadata = { title: c.metaViewTitle, robots: { index: false, follow: false } };

export default async function CertificatePage({ params, searchParams }) {
    const [{ code }, query] = await Promise.all([params, searchParams]);
    if (!isCode(code)) notFound();
    const user = await requireLearner(`/certificates/${encodeURIComponent(code)}`);
    return (
        <CatalogShell user={user} activeHref="/certificates">
            <CertificateView code={code} print={query?.print === '1'} />
        </CatalogShell>
    );
}
