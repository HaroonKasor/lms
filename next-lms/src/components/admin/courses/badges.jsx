import { CircleAlert, ClipboardList, Package, School, Video } from 'lucide-react';
import { Badge, StatusPill } from '@/components/ui';
import { c } from './strings';

// Course type = Tag (radius 6) with an icon; status = pill with an icon, so
// neither relies on colour alone (Figma v2 list 530:61109).
export const TYPE_META = {
    MEDIA: { tone: 'info', icon: Video },
    EXAM: { tone: 'warning', icon: ClipboardList },
    CLASSROOM: { tone: 'success', icon: School },
    TINCAN: { tone: 'neutral', icon: Package },
};

const STATUS_META = {
    active: { tone: 'success' },
    inactive: { tone: 'neutral' },
    draft: { tone: 'warning', icon: CircleAlert },
};

export function TypeBadge({ type }) {
    const meta = TYPE_META[type];
    if (!meta) return <span className="text-ink-3">—</span>;
    return (
        <Badge tone={meta.tone} icon={meta.icon}>
            {c.type[type]}
        </Badge>
    );
}

export function CourseStatusPill({ status }) {
    const meta = STATUS_META[status] || STATUS_META.inactive;
    return (
        <StatusPill tone={meta.tone} icon={meta.icon}>
            {c.status[status]}
        </StatusPill>
    );
}
