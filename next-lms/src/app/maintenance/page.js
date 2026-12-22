import Link from 'next/link';
import { connection } from 'next/server';
import { maintenanceUntil } from '@/lib/maintenance';
import { Logo } from '@/components/shells/parts';
import SystemPage from '@/components/shells/SystemPage';
import { s } from '@/components/shells/strings';
import { formatMaintenanceTime } from '@/components/shells/maintenanceTime';

export const metadata = {
    title: `${s.maintenanceTitle} · GoSkillUp`,
    robots: { index: false },
};

/**
 * B15.3 (Figma 259:11152). The proxy rewrites every non-exempt page here with
 * HTTP 503 while MAINTENANCE_MODE=1 (src/lib/maintenance.js). No menu: only
 * the logo, the status and the expected return time when MAINTENANCE_UNTIL
 * is set. The small admin link goes to /login, which the proxy exempts.
 */
export default async function MaintenancePage() {
    await connection(); // read the env at request time, not at build time
    const until = maintenanceUntil();
    const back = until ? formatMaintenanceTime(until) : null;

    return (
        <div className="flex min-h-dvh flex-col bg-surface font-brand text-ink">
            <header className="flex h-[68px] items-center border-b border-line px-4 sm:px-10">
                <Logo tagline />
            </header>
            <main id="main" className="flex flex-1 flex-col">
                <SystemPage title={s.maintenanceTitle} figure={back?.time} tone="warn">
                    {back ? (
                        <dl className="m-0 grid w-full max-w-[384px] grid-cols-[auto_minmax(0,1fr)] gap-x-8 gap-y-2 rounded-control-sm border border-line p-4 text-body-sm">
                            <dt className="text-ink-2">{s.maintenanceBack}</dt>
                            <dd className="m-0 font-medium text-ink">
                                <time dateTime={until}>{`${back.date} · ${back.time} ${s.timeSuffix}`}</time>
                            </dd>
                        </dl>
                    ) : null}
                    <p className="m-0 flex items-center gap-2 text-body-sm text-ink-2" role="status">
                        <span aria-hidden="true" className="size-2 rounded-pill bg-warn" />
                        {s.maintenanceStatus}
                    </p>
                </SystemPage>
                <div className="px-4 pb-8 sm:px-10 lg:px-20">
                    <Link href="/login" className="text-body-sm text-ink-2 underline underline-offset-2 hover:text-ink">
                        {s.maintenanceAdmin}
                    </Link>
                </div>
            </main>
        </div>
    );
}
