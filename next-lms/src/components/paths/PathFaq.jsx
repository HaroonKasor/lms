'use client';

import { useId, useState } from 'react';
import { Minus, Plus } from 'lucide-react';
import { cx, colorTransition, focusRing } from '@/components/ui/cx';

/**
 * Learner/AccordionItem stack (244:7415): 1px top border on the stack, rows
 * with a bottom border, a 32px round toggle (blue when open). First row open.
 */
export default function PathFaq({ items }) {
    const [open, setOpen] = useState(0);
    const baseId = useId();
    return (
        <div className="border-t border-line">
            {items.map((item, index) => {
                const isOpen = open === index;
                const panelId = `${baseId}-a${index}`;
                return (
                    <div key={item.q} className="border-b border-line py-5">
                        <h3 className="m-0">
                            <button
                                type="button"
                                aria-expanded={isOpen}
                                aria-controls={panelId}
                                onClick={() => setOpen(isOpen ? -1 : index)}
                                className={cx('flex w-full cursor-pointer items-center gap-4 rounded-tag text-left text-h4 text-ink', focusRing)}
                            >
                                <span className="min-w-0 flex-1">{item.q}</span>
                                <span
                                    aria-hidden="true"
                                    className={cx('inline-flex size-8 shrink-0 items-center justify-center rounded-pill', colorTransition, isOpen ? 'bg-brand text-on-brand' : 'bg-muted text-ink-icon')}
                                >
                                    {isOpen ? <Minus size={16} /> : <Plus size={16} />}
                                </span>
                            </button>
                        </h3>
                        <div id={panelId} hidden={!isOpen} className="pt-3 text-body-lg text-ink-2">
                            {item.a}
                        </div>
                    </div>
                );
            })}
        </div>
    );
}
