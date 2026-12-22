import { CircleCheck, CircleDot, CircleX, Hourglass, TriangleAlert } from 'lucide-react';
import { cx } from './cx';

// Figma: Admin/StatusPill (136:315). Icon + label so status never relies on colour.
// Full radius, so it reads differently from a Badge (radius 6).
const TONES = {
    success: { box: 'bg-success-soft text-success-ink', icon: 'text-success', Icon: CircleCheck },
    warning: { box: 'bg-warn-soft text-warn-ink', icon: 'text-warn-icon', Icon: TriangleAlert },
    danger: { box: 'bg-danger-soft text-danger-ink', icon: 'text-danger', Icon: CircleX },
    info: { box: 'bg-info-soft text-info-ink', icon: 'text-info', Icon: Hourglass },
    neutral: { box: 'bg-muted text-ink-2', icon: 'text-ink-3', Icon: CircleDot },
};

export default function StatusPill({ tone = 'neutral', icon, children, className }) {
    const style = TONES[tone] || TONES.neutral;
    const Icon = icon || style.Icon;
    return (
        <span
            className={cx(
                'inline-flex h-6 max-w-full shrink-0 items-center gap-1 rounded-pill pl-1.5 pr-2 text-caption font-medium whitespace-nowrap',
                style.box,
                className,
            )}
        >
            <Icon aria-hidden="true" size={14} className={cx('shrink-0', style.icon)} />
            <span className="truncate">{children}</span>
        </span>
    );
}
