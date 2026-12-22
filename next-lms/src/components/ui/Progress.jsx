import { cx } from './cx';
import { t } from './strings';

/**
 * Figma Learner/Progress (203:2734): 6px track on bg/muted, blue/600 fill,
 * full radius. Completed courses use the success fill (B1.1 card v3).
 */
const FILL = { brand: 'bg-brand', success: 'bg-success' };

function clamp(value, max) {
    const n = Number(value) || 0;
    return Math.max(0, Math.min(max, n));
}

export function ProgressBar({ value = 0, max = 100, label = t.progress, tone = 'brand', height = 6, className }) {
    const v = clamp(value, max);
    const pct = max ? Math.round((v / max) * 100) : 0;
    return (
        <div
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={max}
            aria-valuenow={v}
            aria-valuetext={t.percent(pct)}
            className={cx('w-full overflow-hidden rounded-pill bg-muted', className)}
            style={{ height }}
        >
            <div
                className={cx('h-full rounded-pill transition-[width] duration-300 ease-out motion-reduce:transition-none', FILL[tone] || FILL.brand)}
                style={{ width: `${pct}%` }}
            />
        </div>
    );
}

/**
 * Circular progress for compact places (dashboard, path summary).
 * tone: brand | success | inverse (white on a dark or dimmed surface, e.g. the B3.4 countdown).
 */
export function ProgressRing({ value = 0, max = 100, size = 56, stroke = 6, label = t.progress, tone = 'brand', showValue = true, className }) {
    const v = clamp(value, max);
    const pct = max ? Math.round((v / max) * 100) : 0;
    const r = (size - stroke) / 2;
    const c = 2 * Math.PI * r;
    return (
        <div
            role="progressbar"
            aria-label={label}
            aria-valuemin={0}
            aria-valuemax={max}
            aria-valuenow={v}
            aria-valuetext={t.percent(pct)}
            className={cx('relative inline-flex shrink-0 items-center justify-center', className)}
            style={{ width: size, height: size }}
        >
            <svg aria-hidden="true" width={size} height={size} viewBox={`0 0 ${size} ${size}`} className="-rotate-90">
                <circle cx={size / 2} cy={size / 2} r={r} fill="none" strokeWidth={stroke} className={tone === 'inverse' ? 'stroke-on-inverse/30' : 'stroke-muted'} />
                <circle
                    cx={size / 2}
                    cy={size / 2}
                    r={r}
                    fill="none"
                    strokeWidth={stroke}
                    strokeLinecap="round"
                    strokeDasharray={c}
                    strokeDashoffset={c * (1 - pct / 100)}
                    className={cx(
                        'transition-[stroke-dashoffset] duration-300 ease-out motion-reduce:transition-none',
                        tone === 'success' ? 'stroke-success' : tone === 'inverse' ? 'stroke-on-inverse' : 'stroke-brand',
                    )}
                />
            </svg>
            {showValue ? (
                <span aria-hidden="true" className={cx('absolute text-caption font-semibold tabular-nums', tone === 'inverse' ? 'text-on-inverse' : 'text-ink')}>
                    {t.percent(pct)}
                </span>
            ) : null}
        </div>
    );
}

export default ProgressBar;
