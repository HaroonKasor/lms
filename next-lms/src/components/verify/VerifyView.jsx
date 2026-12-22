import { BadgeCheck, CircleAlert, CircleX, Clock } from 'lucide-react';
import { cx } from '@/components/ui';
import SectionError from '@/components/landing/SectionError';
import VerifyForm from './VerifyForm';
import { verifyStrings as s } from './strings';

/** Page frame shared by /verify and /verify/[code] (B5.6/B5.7). */
export function VerifyFrame({ code = '', children }) {
    return (
        <div className="min-h-[calc(100dvh-68px)] bg-canvas">
            <div className="mx-auto flex w-full max-w-[662px] flex-col gap-6 px-4 pb-24 pt-10 sm:pt-14">
                <h1 className="m-0 text-h2 text-ink">{s.title}</h1>
                <VerifyForm initialCode={code} />
                {children}
            </div>
        </div>
    );
}

const TONES = { success: 'bg-success-soft text-success', danger: 'bg-danger-soft text-danger', warn: 'bg-warn-soft text-warn-icon' };

function Card({ tone, icon: Icon, title, children }) {
    return (
        <section aria-labelledby="verify-result" role="status" className="flex flex-col gap-5 rounded-control border border-line bg-surface p-6">
            <div className="flex items-center gap-3">
                <span aria-hidden="true" className={cx('flex size-11 shrink-0 items-center justify-center rounded-pill', TONES[tone])}>
                    <Icon size={22} />
                </span>
                <h2 id="verify-result" className="m-0 text-h3 text-ink">
                    {title}
                </h2>
            </div>
            {children}
        </section>
    );
}

function Hint({ children, tone = 'danger' }) {
    return (
        <p className={cx('m-0 flex items-start gap-1.5 text-body-sm', tone === 'danger' ? 'text-danger-ink' : 'text-warn-ink')}>
            <CircleAlert aria-hidden="true" size={14} className="mt-[3px] shrink-0" />
            <span>{children}</span>
        </p>
    );
}

/** Result card for one view from toView(). */
export function VerifyResult({ view }) {
    if (view.kind === 'valid') {
        return (
            <Card tone="success" icon={BadgeCheck} title={s.valid}>
                <dl className="m-0 flex flex-col">
                    {view.rows.map((row) => (
                        <div key={row.label} className="flex gap-4 border-b border-line py-3 text-body">
                            <dt className="w-[110px] shrink-0 text-ink-3">{row.label}</dt>
                            <dd className={cx('m-0 min-w-0 flex-1 break-all font-medium text-ink', row.mono ? 'font-code text-body-sm' : 'break-words')}>{row.value}</dd>
                        </div>
                    ))}
                </dl>
            </Card>
        );
    }
    if (view.kind === 'revoked') {
        return (
            <Card tone="danger" icon={CircleX} title={s.revoked}>
                <Hint>{s.revokedHint}</Hint>
            </Card>
        );
    }
    if (view.kind === 'rateLimited') {
        return (
            <Card tone="warn" icon={Clock} title={s.rateLimited}>
                <Hint tone="warn">{s.rateLimitedHint(view.wait)}</Hint>
            </Card>
        );
    }
    if (view.kind === 'notFound') {
        return (
            <Card tone="danger" icon={CircleX} title={s.notFound}>
                <Hint>{s.notFoundHint}</Hint>
            </Card>
        );
    }
    return <SectionError title={s.failed} className="px-0" />;
}
