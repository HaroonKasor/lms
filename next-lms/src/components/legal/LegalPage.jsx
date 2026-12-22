import Link from 'next/link';
import { cx } from '@/components/ui';
import { buttonClasses } from '@/components/ui/buttonStyles';
import { CONTAINER } from '@/components/landing/parts';
import CookieSettingsButton from '@/components/shells/CookieSettingsButton';
import LegalToc from './LegalToc';
import { legalStrings as t } from './strings';

/**
 * Legal document layout (Figma B11.1 248:7617 / B11.2 249:7686): title band,
 * sticky numbered TOC on the left, numbered sections on the right.
 * Static content: rendered on the server, only the TOC is client JS.
 */
export default function LegalPage({ doc }) {
    const tocSections = doc.sections.map(({ id, title }) => ({ id, title }));
    return (
        <article aria-labelledby="legal-title">
            <header className="border-b border-line">
                <div className={cx(CONTAINER, 'flex flex-col gap-2 py-10 sm:py-14')}>
                    <h1 id="legal-title" className="m-0 text-[32px] font-semibold leading-[48px] tracking-[-0.01em] text-ink sm:text-[48px] sm:leading-[60px]">
                        {doc.title}
                    </h1>
                    <p className="m-0 text-body text-ink-3">{t.updated(doc.updated)}</p>
                </div>
            </header>
            <div className={cx(CONTAINER, 'flex flex-col gap-8 pb-16 pt-8 sm:pb-24 lg:flex-row lg:items-start lg:gap-16 lg:pt-12')}>
                <aside className="lg:w-[276px] lg:shrink-0 lg:self-stretch">
                    <LegalToc sections={tocSections} related={doc.related} />
                </aside>
                <div className="flex min-w-0 max-w-[760px] flex-1 flex-col gap-10 text-body text-ink-2">
                    <p className="m-0 text-body-lg text-ink-2">{doc.intro}</p>
                    {doc.sections.map((section, i) => (
                        <section key={section.id} id={section.id} aria-labelledby={`${section.id}-title`} className="flex scroll-mt-24 flex-col gap-3">
                            <h2 id={`${section.id}-title`} className="m-0 text-h2 text-ink">
                                {`${i + 1}. ${section.title}`}
                            </h2>
                            {section.lead ? <p className="m-0">{section.lead}</p> : null}
                            {section.paragraphs?.map((text) => (
                                <p key={text} className="m-0">
                                    {text}
                                </p>
                            ))}
                            {section.items ? (
                                <ul className="m-0 flex list-disc flex-col gap-2 pl-5 marker:text-ink-3">
                                    {section.items.map((item) => (
                                        <li key={item.text}>
                                            {item.label ? <strong className="font-semibold text-ink">{`${item.label}: `}</strong> : null}
                                            {item.text}
                                        </li>
                                    ))}
                                </ul>
                            ) : null}
                            {section.after?.map((text) => (
                                <p key={text} className="m-0">
                                    {text}
                                </p>
                            ))}
                            {section.cookieButton || section.cta ? (
                                <div className="flex flex-wrap gap-3 pt-1">
                                    {section.cookieButton ? <CookieSettingsButton>{t.cookieSettings}</CookieSettingsButton> : null}
                                    {section.cta ? (
                                        <Link href={section.cta.href} className={cx(buttonClasses({ variant: 'secondary', size: 'lg', pill: true }), 'border-line shadow-none')}>
                                            {section.cta.label}
                                        </Link>
                                    ) : null}
                                </div>
                            ) : null}
                        </section>
                    ))}
                </div>
            </div>
        </article>
    );
}
