import Link from 'next/link';
import { Award, BookOpen, Captions, ChevronRight, CircleHelp, ClipboardCheck, FileText, ShieldCheck, Sparkles, User, Wrench } from 'lucide-react';
import { buttonClasses, cx } from '@/components/ui';
import { colorTransition, focusRing } from '@/components/ui/cx';
import AskAssistantButton from './AskAssistantButton';
import { splitMatches } from './highlight';
import { helpStrings as s } from './strings';

// iconKey values from the help seed → lucide icons. Unknown keys get a neutral icon.
const ICONS = {
    user: User,
    'book-open': BookOpen,
    captions: Captions,
    award: Award,
    sparkles: Sparkles,
    'shield-check': ShieldCheck,
    'clipboard-check': ClipboardCheck,
    wrench: Wrench,
};

export function iconFor(key) {
    return ICONS[key] || CircleHelp;
}

/** Learner/HelpTile grid (B13.1, B13.3b). */
export function CategoryTiles({ categories }) {
    return (
        <ul className="m-0 grid list-none grid-cols-1 gap-6 p-0 sm:grid-cols-2 lg:grid-cols-3">
            {categories.map((category) => {
                const Icon = iconFor(category.iconKey);
                return (
                    <li key={category.slug} className="flex">
                        <Link
                            href={`/help/${encodeURIComponent(category.slug)}`}
                            className={cx('group flex w-full flex-col items-start gap-4 rounded-control border border-line bg-surface p-6', colorTransition, focusRing, 'ui-hover:border-line-strong')}
                        >
                            <span aria-hidden="true" className="flex size-11 items-center justify-center rounded-control-sm bg-brand-soft text-brand-strong">
                                <Icon size={22} />
                            </span>
                            <span className="text-h4 text-ink group-hover:text-brand-strong">{category.title}</span>
                            <span className="text-body text-ink-3 tabular-nums">{s.questionCount(category.articleCount)}</span>
                        </Link>
                    </li>
                );
            })}
        </ul>
    );
}

/** "ยังหาคำตอบไม่เจอ" — stacked card (B13.1/B13.3) or a row banner (B13.2). */
export function StillStuck({ contactHref = '/contact', layout = 'stack', manualUrl = null, className }) {
    const manual = manualUrl ? (
        <a href={manualUrl} target="_blank" rel="noopener noreferrer" className={cx('inline-flex min-h-11 items-center gap-1.5 rounded-tag text-body font-semibold text-brand-strong ui-hover:text-ink', focusRing)}>
            <FileText aria-hidden="true" size={16} />
            {s.manual}
        </a>
    ) : null;
    if (layout === 'row') {
        return (
            <section aria-label={s.stillStuck} className={cx('flex flex-col gap-4 rounded-control bg-subtle px-6 py-5 sm:flex-row sm:items-center', className)}>
                <h2 className="m-0 flex-1 text-h4 text-ink">{s.stillStuck}</h2>
                <div className="flex flex-wrap gap-3">
                    <Link href={contactHref} className={cx(buttonClasses({ variant: 'secondary', size: 'lg', pill: true }), 'border-line shadow-none')}>
                        {s.contact}
                    </Link>
                    <AskAssistantButton />
                </div>
            </section>
        );
    }
    return (
        <section aria-label={s.stillStuck} className={cx('flex flex-col gap-4 rounded-control bg-subtle p-7', className)}>
            <h2 className="m-0 text-h3 text-ink">{s.stillStuck}</h2>
            <AskAssistantButton block />
            <Link href={contactHref} className={cx(buttonClasses({ variant: 'secondary', size: 'lg', pill: true, block: true }), 'border-line shadow-none')}>
                {s.contact}
            </Link>
            {manual}
        </section>
    );
}

/** Text with every match of `query` marked; plain React text, never HTML. */
export function Highlighted({ text, query, markClassName = 'bg-transparent font-semibold text-ink' }) {
    return splitMatches(text, query).map((part, i) =>
        part.match ? (
            <mark key={i} className={markClassName}>
                {part.text}
            </mark>
        ) : (
            <span key={i}>{part.text}</span>
        ),
    );
}

/** One "Question link" row (B13.1 popular list). */
export function QuestionRow({ href, title, category }) {
    return (
        <li className="border-b border-line">
            <Link href={href} className={cx('group flex min-h-11 items-center gap-4 py-[18px]', colorTransition, 'rounded-tag outline-none ui-focus-visible:outline-2 ui-focus-visible:outline-offset-2 ui-focus-visible:outline-focus')}>
                <span className="min-w-0 flex-1 text-body-lg font-medium text-ink group-hover:text-brand-strong">{title}</span>
                {category ? <span className="hidden shrink-0 text-body text-ink-3 sm:inline">{category}</span> : null}
                <ChevronRight aria-hidden="true" size={18} className="shrink-0 text-ink-3" />
            </Link>
        </li>
    );
}
