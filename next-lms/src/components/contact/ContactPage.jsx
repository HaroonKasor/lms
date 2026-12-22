import Link from 'next/link';
import { cx } from '@/components/ui';
import { CONTAINER } from '@/components/landing/parts';
import ContactForm from './ContactFormPanel';
import { contactStrings as s } from './strings';

function InfoRow({ label, children }) {
    return (
        <div className="flex gap-4 text-body">
            <dt className="w-[120px] shrink-0 text-ink-3">{label}</dt>
            <dd className="m-0 min-w-0 flex-1 break-words font-medium text-ink">{children}</dd>
        </div>
    );
}

/** /contact (B10.1–B10.3): form on the left, contact channels on the right. */
export default function ContactPage({ topics, defaultTopic, reference }) {
    return (
        <div className={cx(CONTAINER, 'flex flex-col gap-10 pb-16 pt-10 sm:pb-24 sm:pt-16')}>
            <h1 className="m-0 text-[32px] font-semibold leading-[48px] tracking-[-0.01em] text-ink sm:text-[48px] sm:leading-[60px]">{s.title}</h1>
            <div className="flex flex-col gap-10 lg:flex-row lg:items-start lg:gap-20">
                <div className="min-w-0 flex-1 lg:max-w-[720px]">
                    <ContactForm topics={topics} defaultTopic={defaultTopic} reference={reference} />
                </div>
                <aside aria-labelledby="contact-side-title" className="flex flex-col gap-4 rounded-control bg-subtle p-7 lg:w-[400px] lg:shrink-0">
                    <h2 id="contact-side-title" className="m-0 text-h4 text-ink">
                        {s.side.title}
                    </h2>
                    <dl className="m-0 flex flex-col gap-4">
                        <InfoRow label={s.side.emailLabel}>
                            <a href={`mailto:${s.side.emailValue}`} className="text-ink hover:text-brand-strong">
                                {s.side.emailValue}
                            </a>
                        </InfoRow>
                        <InfoRow label={s.side.replyLabel}>{s.side.replyValue}</InfoRow>
                        <InfoRow label={s.side.hoursLabel}>{s.side.hoursValue}</InfoRow>
                        <InfoRow label={s.side.generalLabel}>
                            <Link href="/help" className="text-brand-strong hover:text-ink">
                                {s.side.generalLink}
                            </Link>
                        </InfoRow>
                    </dl>
                </aside>
            </div>
        </div>
    );
}
