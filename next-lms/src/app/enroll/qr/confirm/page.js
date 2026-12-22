import CatalogShell from '@/components/catalog/CatalogShell';
import { getShellUser } from '@/components/catalog/shellUser';
import QrEnrollView from '@/components/qr-enroll/QrEnrollView';
import { loadQrEnrolment } from '@/components/qr-enroll/qrData';
import { q } from '@/components/qr-enroll/strings';

// L6.1 / L6.2 / L6.3 QR enrolment confirm (Figma 285:1166, 285:1296, 285:1399).
// Public page: visitors see the login prompt. The signed token decides the
// course and round; confirming goes to GET /enroll/qr, which enrols.

export const metadata = { title: q.metaTitle, robots: { index: false, follow: false }, referrer: 'no-referrer' };

export default async function QrConfirmPage({ searchParams }) {
    const { t } = await searchParams;
    const token = typeof t === 'string' ? t.trim() : '';
    const [user, data] = await Promise.all([getShellUser(), loadQrEnrolment(token)]);
    return (
        <CatalogShell user={user} activeHref={null}>
            <QrEnrollView data={data} userName={user ? user.fullName || user.username : null} />
        </CatalogShell>
    );
}
