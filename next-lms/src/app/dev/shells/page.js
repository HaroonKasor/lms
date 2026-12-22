import Link from 'next/link';
import { notFound } from 'next/navigation';

export const metadata = { title: 'Shells', robots: { index: false, follow: false } };

const SHELLS = [
    ['public', 'PublicShell (ยังไม่เข้าสู่ระบบ)'],
    ['public-user', 'PublicShell (เข้าสู่ระบบแล้ว)'],
    ['learner', 'LearnerShell'],
    ['admin', 'AdminShell (ผู้ดูแล)'],
    ['instructor', 'AdminShell (ผู้สอน)'],
    ['player', 'PlayerShell'],
    ['reader', 'ReaderShell'],
    ['states', 'BrandLoader + CookieBar'],
];

// Developer index of the shell previews. Never served in production.
export default function DevShellsIndex() {
    if (process.env.NODE_ENV === 'production') notFound();
    return (
        <main className="mx-auto flex max-w-xl flex-col gap-3 p-8 font-brand">
            <h1 className="m-0 text-h2 text-ink">Shells</h1>
            <ul className="m-0 flex list-disc flex-col gap-2 pl-6 text-body">
                {SHELLS.map(([key, label]) => (
                    <li key={key}>
                        <Link href={`/dev/shells/${key}`} className="text-brand-strong underline">
                            {label}
                        </Link>
                    </li>
                ))}
                <li>
                    <Link href="/maintenance" className="text-brand-strong underline">
                        /maintenance
                    </Link>
                </li>
                <li>
                    <Link href="/xyz-not-a-page" className="text-brand-strong underline">
                        404
                    </Link>
                </li>
            </ul>
        </main>
    );
}
