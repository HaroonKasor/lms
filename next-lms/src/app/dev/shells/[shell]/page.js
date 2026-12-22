import { notFound } from 'next/navigation';
import ShellPreview from './ShellPreview';

export const metadata = { title: 'Shell preview', robots: { index: false, follow: false } };

const KNOWN = new Set(['public', 'public-user', 'learner', 'admin', 'instructor', 'player', 'reader', 'states', 'boom']);

// Developer preview of one shell with sample content. Never served in production.
export default async function DevShellPage({ params }) {
    if (process.env.NODE_ENV === 'production') notFound();
    const { shell } = await params;
    if (!KNOWN.has(shell)) notFound();
    // Dev-only: proves src/app/error.js (B15.2) renders with a digest reference.
    if (shell === 'boom') throw new Error('Deliberate dev-only error for the 500 preview');
    return <ShellPreview shell={shell} />;
}
