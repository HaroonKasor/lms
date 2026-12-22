'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { ChevronDown } from 'lucide-react';
import { cx } from '@/components/ui';
import { colorTransition } from '@/components/ui/cx';
import { activeSection } from './scrollSpy';
import { legalStrings as t } from './strings';

const OFFSET = 120; // sticky header (68) + breathing room

/**
 * "ในหน้านี้" table of contents (B11.1/B11.2): sticky with scroll-spy from
 * 1024px, a collapsed <details> above the text on phones.
 */
export default function LegalToc({ sections, related }) {
    const [active, setActive] = useState(sections[0]?.id || null);

    useEffect(() => {
        let frame = 0;
        const update = () => {
            frame = 0;
            const tops = sections
                .map((section) => {
                    const el = document.getElementById(section.id);
                    return el ? { id: section.id, top: el.getBoundingClientRect().top } : null;
                })
                .filter(Boolean);
            const atBottom = window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 2;
            setActive(activeSection(tops, OFFSET, atBottom));
        };
        const onScroll = () => {
            if (!frame) frame = requestAnimationFrame(update);
        };
        update();
        window.addEventListener('scroll', onScroll, { passive: true });
        window.addEventListener('resize', onScroll);
        return () => {
            if (frame) cancelAnimationFrame(frame);
            window.removeEventListener('scroll', onScroll);
            window.removeEventListener('resize', onScroll);
        };
    }, [sections]);

    const links = (
        <ol className="m-0 flex list-none flex-col p-0">
            {sections.map((section, i) => {
                const current = section.id === active;
                return (
                    <li key={section.id}>
                        <a
                            href={`#${section.id}`}
                            aria-current={current ? 'location' : undefined}
                            className={cx(
                                '-ml-px flex min-h-10 items-center border-l-2 px-3 py-1.5 text-body-sm',
                                colorTransition,
                                'outline-none ui-focus-visible:outline-2 ui-focus-visible:-outline-offset-2 ui-focus-visible:outline-focus',
                                current ? 'border-brand bg-brand-soft font-medium text-brand-strong' : 'border-transparent text-ink-2 ui-hover:text-ink',
                            )}
                        >
                            {`${i + 1}. ${section.title}`}
                        </a>
                    </li>
                );
            })}
        </ol>
    );

    return (
        <>
            {/* Phones and tablets: collapsible, closed by default. */}
            <details className="group rounded-control-sm border border-line bg-surface lg:hidden">
                <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 px-4 text-body font-medium text-ink [&::-webkit-details-marker]:hidden">
                    {t.onThisPage}
                    <ChevronDown aria-hidden="true" size={18} className="text-ink-3 transition-transform group-open:rotate-180 motion-reduce:transition-none" />
                </summary>
                <nav aria-label={t.onThisPage} className="border-t border-line px-2 py-2 [&_ol]:border-l [&_ol]:border-line">
                    {links}
                </nav>
            </details>

            {/* Desktop: sticky, with the current section marked. */}
            <div className="sticky top-[92px] hidden flex-col gap-6 lg:flex">
                <nav aria-label={t.onThisPage} className="flex flex-col gap-2">
                    <p className="m-0 text-caption text-ink-3">{t.onThisPage}</p>
                    <div className="border-l border-line">{links}</div>
                </nav>
                {related ? (
                    <div className="flex flex-col gap-1 rounded-control-sm bg-subtle p-4">
                        <p className="m-0 text-caption text-ink-3">{t.related}</p>
                        <Link href={related.href} className="w-fit rounded-tag text-body-sm font-medium text-brand-strong ui-hover:text-ink">
                            {related.label}
                        </Link>
                    </div>
                ) : null}
            </div>
        </>
    );
}
