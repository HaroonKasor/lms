import Link from 'next/link';
import { CalendarClock, CalendarX2, Hourglass } from 'lucide-react';
import PlayerShell from '@/components/shells/PlayerShell';
import { buttonClasses } from '@/components/ui';
import { s } from './strings';

const STATES = {
    PENDING_APPROVAL: { Icon: Hourglass, fallback: s.blockedPending },
    LEARN_WINDOW_NOT_STARTED: { Icon: CalendarClock, fallback: s.blockedNotStarted },
    LEARN_WINDOW_EXPIRED: { Icon: CalendarX2, fallback: s.blockedExpired },
};

/**
 * Enrolled, but the player API says "not now" (403 PENDING_APPROVAL /
 * LEARN_WINDOW_NOT_STARTED / LEARN_WINDOW_EXPIRED). The backend's Thai
 * message is the title; the only action is back to the course.
 */
export default function PlayerBlocked({ course, code, message }) {
    const { Icon, fallback } = STATES[code] || STATES.PENDING_APPROVAL;
    const href = `/courses/${Number(course.id)}`;
    return (
        <PlayerShell backHref={href} title={course.title}>
            <div role="status" className="mx-auto flex max-w-state-box flex-col items-center gap-4 px-4 py-16 text-center">
                <Icon aria-hidden="true" size={40} strokeWidth={1.75} className="text-ink-3" />
                <p className="m-0 text-h4 text-ink">{message || fallback}</p>
                <Link href={href} className={buttonClasses({ variant: 'secondary', size: 'lg', pill: true })}>
                    {s.backToCourse}
                </Link>
            </div>
        </PlayerShell>
    );
}
