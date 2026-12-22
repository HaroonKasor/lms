import Link from 'next/link';
import { CircleCheck, CircleSlash, Hourglass, Pause, Trash2 } from 'lucide-react';
import { Avatar, StatusPill } from '@/components/ui';
import { displayName, statusOf } from './rows';
import { u } from './strings';

const STATUS_META = {
    active: { tone: 'success', icon: CircleCheck },
    suspended: { tone: 'danger', icon: Pause },
    pending: { tone: 'warning', icon: Hourglass },
    closed: { tone: 'neutral', icon: CircleSlash },
    trash: { tone: 'neutral', icon: Trash2 },
};

/** Status with an icon, so it never relies on colour (Figma Admin/StatusPill). */
export function UserStatusPill({ user, status }) {
    const key = status || statusOf(user);
    const meta = STATUS_META[key] || STATUS_META.suspended;
    return (
        <StatusPill tone={meta.tone} icon={meta.icon}>
            {u.status[key]}
        </StatusPill>
    );
}

/** Avatar + name + username (mono), the name links to the detail page when `href` is given. */
export function UserCell({ user, href }) {
    const name = displayName(user);
    return (
        <div className="flex min-w-0 items-center gap-3">
            <Avatar src={user.avatar || null} name={name} size="sm" />
            <div className="flex min-w-0 flex-col">
                {href ? (
                    <Link href={href} className="truncate text-body font-medium text-ink ui-hover:text-brand-strong">
                        {name}
                    </Link>
                ) : (
                    <span className="truncate text-body font-medium text-ink">{name}</span>
                )}
                {user.username ? <span className="truncate font-code text-caption text-ink-3">{user.username}</span> : null}
            </div>
        </div>
    );
}
