import { redirect } from 'next/navigation';
import PublicShell from '@/components/shells/PublicShell';
import { getHeaderUser } from '@/components/shells/headerUser';
import { VerifyFrame } from '@/components/verify/VerifyView';
import { normaliseCode } from '@/components/verify/verifyResult';
import { verifyStrings as s } from '@/components/verify/strings';

export const metadata = {
    title: s.metaTitle,
    robots: { index: false, follow: false },
};

/** /verify: the form. /verify?code=X redirects to the canonical /verify/X. */
export default async function VerifyHome({ searchParams }) {
    const { code } = await searchParams;
    const value = normaliseCode(typeof code === 'string' ? code : '');
    if (value) redirect(`/verify/${encodeURIComponent(value)}`);
    return (
        <PublicShell user={await getHeaderUser()} activeHref="/verify">
            <VerifyFrame />
        </PublicShell>
    );
}
