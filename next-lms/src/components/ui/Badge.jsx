import { cx } from './cx';

// Figma: Admin v2/Tag (527:19582) — 24 high, radius 6, caption medium.
// For categories such as course type. Status uses StatusPill instead.
const TONES = {
    neutral: { box: 'bg-muted text-ink-2', icon: 'text-ink-3' },
    info: { box: 'bg-info-soft text-info-ink', icon: 'text-info' },
    success: { box: 'bg-success-soft text-success-ink', icon: 'text-success' },
    warning: { box: 'bg-warn-soft text-warn-ink', icon: 'text-warn-icon' },
    danger: { box: 'bg-danger-soft text-danger-ink', icon: 'text-danger' },
};

export default function Badge({ tone = 'neutral', icon: Icon, children, className }) {
    const style = TONES[tone] || TONES.neutral;
    return (
        <span
            className={cx(
                'inline-flex h-6 max-w-full shrink-0 items-center gap-1 rounded-tag text-caption font-medium whitespace-nowrap',
                Icon ? 'pl-1.5 pr-2' : 'px-2',
                style.box,
                className,
            )}
        >
            {Icon ? <Icon aria-hidden="true" size={14} className={cx('shrink-0', style.icon)} /> : null}
            <span className="truncate">{children}</span>
        </span>
    );
}
