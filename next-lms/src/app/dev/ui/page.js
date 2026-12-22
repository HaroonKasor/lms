import { notFound } from 'next/navigation';
import UiPreview from './UiPreview';

export const metadata = {
    title: 'UI primitives',
    robots: { index: false, follow: false },
};

// Developer gallery of the shared primitives. Never served in production.
export default function DevUiPage() {
    if (process.env.NODE_ENV === 'production') {
        notFound();
    }
    return <UiPreview />;
}
