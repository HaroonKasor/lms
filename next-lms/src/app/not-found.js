import Link from 'next/link';
import { Search } from 'lucide-react';
import { buttonClasses } from '@/components/ui/buttonStyles';
import PublicShell from '@/components/shells/PublicShell';
import SystemPage from '@/components/shells/SystemPage';
import { s } from '@/components/shells/strings';

export const metadata = {
    title: `${s.error404Title} · GoSkillUp`,
    robots: { index: false },
};

// B15.1 (Figma 259:11030). Next.js sends this with HTTP 404.
export default function NotFound() {
    return (
        <PublicShell activeHref={null}>
            <SystemPage eyebrow={s.error404Eyebrow} title={s.error404Title} figure="404" tone="brand">
                <form role="search" action="/courses" method="get" className="w-full max-w-[328px]">
                    <label className="relative block">
                        <span className="sr-only">{s.search}</span>
                        <Search aria-hidden="true" size={18} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-3" />
                        <input
                            type="search"
                            name="q"
                            maxLength={100}
                            placeholder={s.search}
                            className="h-11 w-full rounded-pill border border-line-input bg-surface pl-11 pr-4 text-body text-ink outline-none placeholder:text-ink-3 focus:border-brand focus:ring-1 focus:ring-brand"
                        />
                    </label>
                </form>
                <div className="flex flex-wrap gap-3">
                    <Link href="/" className={buttonClasses({ variant: 'primary', size: 'md', pill: true })}>
                        {s.goHome}
                    </Link>
                    <Link href="/courses" className={buttonClasses({ variant: 'secondary', size: 'md', pill: true })}>
                        {s.browseCourses}
                    </Link>
                </div>
            </SystemPage>
        </PublicShell>
    );
}
