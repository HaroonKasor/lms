import Image from 'next/image';
import Link from 'next/link';
import { ArrowRight, Minus, Plus } from 'lucide-react';
import { buttonClasses, cx } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import Certificate3D from '@/components/certificate/Certificate3D';
import { CONTAINER, SectionHead } from './parts';
import { landingStrings } from './strings';

// Landing sections whose content is fixed copy from Figma B0.1 (no data).

/** 2 · เลือกตามเป้าหมาย (404:11275). Each card is one link. */
export function GoalsSection() {
    const g = landingStrings.goals;
    return (
        <section aria-labelledby="landing-goals" className={cx(CONTAINER, 'flex flex-col gap-8 pb-16 pt-6 lg:pb-24 lg:pt-10')}>
            <SectionHead id="landing-goals" title={g.title} />
            <ul className="m-0 grid list-none grid-cols-1 gap-6 p-0 md:grid-cols-3">
                {g.items.map((item, index) => {
                    const featured = index === 0;
                    return (
                        <li key={item.key} className="flex">
                            <Link
                                href={item.href}
                                className={cx(
                                    'group flex w-full flex-col gap-3 rounded-control px-6 pb-7 pt-8 sm:px-8',
                                    colorTransition,
                                    focusRing,
                                    featured ? 'bg-brand text-on-brand ui-hover:bg-brand-strong' : 'border border-line bg-surface ui-hover:border-line-strong',
                                )}
                            >
                                <h3 className={cx('m-0 text-h3', featured ? 'text-on-brand' : 'text-ink')}>{item.title}</h3>
                                <p className={cx('m-0 text-body', featured ? 'text-on-brand' : 'text-ink-2')}>{item.body}</p>
                                <span aria-hidden="true" className="h-6 flex-1" />
                                <span className={cx('inline-flex items-center gap-1.5 text-body font-semibold', featured ? 'text-on-brand' : 'text-brand-strong')}>
                                    {item.link}
                                    <ArrowRight aria-hidden="true" size={16} className="transition-transform duration-150 group-hover:translate-x-0.5 motion-reduce:transition-none motion-reduce:group-hover:translate-x-0" />
                                </span>
                            </Link>
                        </li>
                    );
                })}
            </ul>
        </section>
    );
}

/**
 * 5 · เรียนกับเราเป็นยังไง (405:11513). The product crops are static screens from
 * Figma; step 4 is the live 3D certificate (hover tilt, click / button flip),
 * loaded when it scrolls near, with the Figma crop as its static fallback.
 */
export function StepsSection() {
    const st = landingStrings.steps;
    return (
        <section aria-labelledby="landing-steps" className={cx(CONTAINER, 'flex flex-col gap-8 py-16 lg:py-24')}>
            <SectionHead id="landing-steps" title={st.title} />
            <ol className="m-0 grid list-none grid-cols-1 gap-x-6 gap-y-10 p-0 sm:grid-cols-2 lg:grid-cols-4">
                {st.items.map((item, index) => (
                    <li key={item.key} className="flex min-w-0 flex-col gap-4">
                        {item.key === 'certificate' ? (
                            <Certificate3D
                                variant="inline"
                                imageClassName=""
                                frontSrc="/images/certificate/front.webp"
                                fallbackSrc={item.image}
                                verifyUrl="/verify"
                                code={st.demo.code}
                                issuedAt={st.demo.issuedAt}
                                learnerName={st.demo.learnerName}
                                courseTitle={st.demo.courseTitle}
                            />
                        ) : (
                            <Image
                                src={item.image}
                                alt=""
                                width={282}
                                height={200}
                                sizes="(max-width: 640px) 100vw, (max-width: 1024px) 50vw, 282px"
                                className="h-auto w-full"
                            />
                        )}
                        <div className="flex items-center gap-2.5">
                            <span aria-hidden="true" className="flex size-7 shrink-0 items-center justify-center rounded-pill bg-brand text-body-sm font-medium text-on-brand">
                                {index + 1}
                            </span>
                            <h3 className="m-0 min-w-0 flex-1 text-h4 text-ink">{item.title}</h3>
                        </div>
                        <p className="m-0 text-body text-ink-2">{item.body}</p>
                    </li>
                ))}
            </ol>
        </section>
    );
}

/** 6 · แบบทดสอบวัดทักษะ (405:11748): blue/950 band. */
export function AssessmentBand() {
    const a = landingStrings.assessment;
    return (
        <section aria-labelledby="landing-assessment" className="bg-brand-deep">
            <div className={cx(CONTAINER, 'flex flex-col gap-8 py-12 lg:flex-row lg:items-center lg:gap-12 lg:py-16')}>
                <div className="flex min-w-0 flex-1 flex-col gap-6">
                    <h2 id="landing-assessment" className="m-0 text-h2 text-on-inverse sm:text-h1">
                        {a.title}
                    </h2>
                    <ol className="m-0 flex list-none flex-col gap-3 p-0 sm:flex-row sm:flex-wrap sm:gap-8">
                        {a.steps.map((step, index) => (
                            <li key={step} className="flex items-center gap-2.5 text-body font-medium text-on-inverse">
                                <span aria-hidden="true" className="flex size-6 shrink-0 items-center justify-center rounded-pill border border-on-inverse text-caption font-medium">
                                    {index + 1}
                                </span>
                                {step}
                            </li>
                        ))}
                    </ol>
                </div>
                <Link href={a.href} className={cx(buttonClasses({ variant: 'primary', size: 'lg', pill: true }), 'self-start lg:self-auto')}>
                    {a.cta}
                </Link>
            </div>
        </section>
    );
}

/** 10 · คำถามที่พบบ่อย (406:11920). Native <details>: keyboard and screen readers for free, no JS. */
export function FaqSection() {
    const f = landingStrings.faq;
    return (
        <section aria-labelledby="landing-faq" className={cx(CONTAINER, 'flex flex-col gap-8 py-16 lg:flex-row lg:gap-20 lg:py-24')}>
            <h2 id="landing-faq" className="m-0 text-h2 text-ink sm:text-h1 lg:w-80 lg:shrink-0">
                {f.title}
            </h2>
            <div className="min-w-0 flex-1 border-t border-line">
                {f.items.map((item, index) => (
                    <details key={item.q} open={index === 0} className="group border-b border-line">
                        <summary
                            className={cx(
                                'flex cursor-pointer list-none items-center gap-4 py-5 text-h4 text-ink [&::-webkit-details-marker]:hidden',
                                'rounded-tag outline-none ui-focus-visible:outline-2 ui-focus-visible:outline-offset-2 ui-focus-visible:outline-focus',
                            )}
                        >
                            <span className="min-w-0 flex-1">{item.q}</span>
                            <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-pill bg-muted text-ink group-open:bg-brand group-open:text-on-brand">
                                <Plus size={16} className="group-open:hidden" />
                                <Minus size={16} className="hidden group-open:block" />
                            </span>
                        </summary>
                        <p className="m-0 -mt-2 pb-5 text-body-lg text-ink-2">{item.a}</p>
                    </details>
                ))}
            </div>
        </section>
    );
}

/** 11 · เริ่มเรียน (406:11958): blue/600 band with two CTAs. */
export function CtaBand() {
    const c = landingStrings.cta;
    return (
        <section aria-labelledby="landing-cta" className="bg-brand">
            <div className={cx(CONTAINER, 'flex flex-col gap-8 py-14 lg:flex-row lg:items-center lg:gap-12 lg:py-20')}>
                <h2 id="landing-cta" className="m-0 min-w-0 flex-1 text-h2 text-on-brand sm:text-h1">
                    <span className="block">{c.line1}</span>
                    <span className="block">{c.line2}</span>
                </h2>
                <div className="flex flex-wrap gap-3">
                    <Link
                        href="/register"
                        className={cx(
                            'inline-flex h-12 items-center justify-center rounded-pill bg-surface px-7 text-body-lg font-medium text-brand-strong',
                            colorTransition,
                            focusRing,
                            'ui-focus-visible:outline-on-brand ui-hover:bg-brand-soft',
                        )}
                    >
                        {c.register}
                    </Link>
                    <Link
                        href="/contact?topic=organization"
                        className={cx(
                            'inline-flex h-12 items-center justify-center rounded-pill border-2 border-on-brand px-7 text-body-lg font-medium text-on-brand',
                            colorTransition,
                            focusRing,
                            'ui-focus-visible:outline-on-brand ui-hover:bg-brand-strong',
                        )}
                    >
                        {c.organization}
                    </Link>
                </div>
            </div>
        </section>
    );
}
