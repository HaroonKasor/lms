import PublicShell from '@/components/shells/PublicShell';
import { getHeaderUser } from '@/components/shells/headerUser';
import { VerifyFrame, VerifyResult } from '@/components/verify/VerifyView';
import { normaliseCode, toView } from '@/components/verify/verifyResult';
import { verifyStrings as s } from '@/components/verify/strings';
import { callRoute } from '@/components/public/routeCall';
import { GET as verifyRoute } from '@/app/api/certificates/verify/[code]/route';

// Certificate pages show a name: never indexed.
export const metadata = {
    title: s.metaTitle,
    robots: { index: false, follow: false },
};

/**
 * B5.6 valid, B5.7 not found, revoked (B5.7 layout, no holder name), 429.
 * Calls the verify route in-process with the visitor's IP headers, so its
 * 30-per-10-minutes limit still applies per visitor.
 */
export default async function VerifyCode({ params }) {
    const { code: raw } = await params;
    let code = '';
    try {
        code = normaliseCode(decodeURIComponent(raw));
    } catch {
        code = '';
    }
    let view;
    try {
        view = code ? toView(await callRoute(verifyRoute, `/api/certificates/verify/${encodeURIComponent(code)}`, { code }), code) : { kind: 'notFound' };
    } catch {
        view = { kind: 'error' };
    }
    return (
        <PublicShell user={await getHeaderUser()} activeHref="/verify">
            <VerifyFrame code={code}>
                <VerifyResult view={view} />
            </VerifyFrame>
        </PublicShell>
    );
}
