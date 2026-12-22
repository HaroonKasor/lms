'use client';

import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronLeft, ChevronRight, Hourglass } from 'lucide-react';
import { Button, ProgressBar, cx } from '@/components/ui';
import { colorTransition } from '@/components/ui/cx';
import PackagePage from '@/components/player/package/PackagePage';
import { pk } from '@/components/player/package/strings';

/**
 * P2.4 (Figma 342:29885): full-screen preview of the pages being edited, at
 * desktop or phone width. The quiz is read-only here (grading happens on the
 * learner's side only). Images show once their page has been saved.
 */
export default function PackagePreview({ packageId, title, pages, startIndex = 0, onClose }) {
    const [index, setIndex] = useState(Math.min(startIndex, Math.max(0, pages.length - 1)));
    const [device, setDevice] = useState('desktop');
    const closeRef = useRef(null);
    const total = pages.length;
    const raw = pages[index];
    // Unsaved questions have no id yet; number them for the read-only view.
    const page = raw ? { ...raw, questions: (raw.questions || []).map((q, i) => ({ id: i + 1, ...q })) } : null;

    useEffect(() => {
        closeRef.current?.focus();
        const onKey = (event) => {
            if (event.key === 'Escape') onClose();
        };
        document.addEventListener('keydown', onKey);
        return () => document.removeEventListener('keydown', onKey);
    }, [onClose]);

    return (
        <div role="dialog" aria-modal="true" aria-label={`${pk.preview} · ${title}`} className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-canvas font-brand text-ink">
            <header className="sticky top-0 z-10 flex min-h-16 flex-wrap items-center gap-3 border-b border-line bg-surface px-6 py-3 max-sm:px-4">
                <span className="inline-flex items-center gap-1 rounded-pill bg-brand-soft px-2.5 py-1 text-caption font-medium text-brand-strong">
                    <Hourglass aria-hidden="true" size={14} />
                    {pk.preview}
                </span>
                <span className="min-w-0 flex-1 truncate text-body font-semibold text-ink">{title}</span>
                <fieldset className="m-0 flex rounded-control bg-muted p-1 max-sm:hidden" aria-label={pk.previewDevice}>
                    {['desktop', 'mobile'].map((value) => (
                        <label
                            key={value}
                            className={cx(
                                'flex h-8 cursor-pointer items-center rounded-control-sm px-4 text-body-sm font-medium has-[:focus-visible]:outline-solid has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus',
                                colorTransition,
                                device === value ? 'bg-surface text-ink shadow-elev-xs' : 'text-ink-2',
                            )}
                        >
                            <input type="radio" className="sr-only" name="preview-device" checked={device === value} onChange={() => setDevice(value)} />
                            {value === 'desktop' ? pk.desktop : pk.mobile}
                        </label>
                    ))}
                </fieldset>
                <Button ref={closeRef} variant="secondary" leadingIcon={ArrowLeft} onClick={onClose}>
                    {pk.backToEdit}
                </Button>
            </header>
            <main className={cx('mx-auto flex w-full flex-col gap-4 px-4 py-8', device === 'mobile' ? 'max-w-[390px]' : 'max-w-[720px]')}>
                {page ? <PackagePage key={index} packageId={packageId} page={page} /> : null}
                <div className="flex items-center gap-4">
                    <Button variant="secondary" pill leadingIcon={ChevronLeft} disabled={index === 0} onClick={() => setIndex((i) => i - 1)}>
                        {pk.prev}
                    </Button>
                    <div className="flex flex-1 flex-col items-center gap-1.5">
                        <span className="text-body-sm text-ink-2 tabular-nums">{pk.pageOf(index + 1, total)}</span>
                        <ProgressBar value={total ? ((index + 1) / total) * 100 : 0} label={pk.pageOf(index + 1, total)} className="w-full max-w-[200px]" />
                    </div>
                    <Button pill leadingIcon={ChevronRight} disabled={index >= total - 1} onClick={() => setIndex((i) => i + 1)}>
                        {pk.next}
                    </Button>
                </div>
            </main>
        </div>
    );
}
