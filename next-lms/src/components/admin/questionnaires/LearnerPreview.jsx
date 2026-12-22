'use client';

import { useEffect, useRef } from 'react';
import { Eye, X } from 'lucide-react';
import { Button, Textarea, cx } from '@/components/ui';
import ScaleInput from '@/components/questionnaire/ScaleInput';
import { Portal, useFocusTrap, useScrollLock } from '@/components/ui/overlay';
import { numbering } from './model';
import { q } from './strings';

/**
 * L-C3 (Figma 264:3994): what a learner sees, drawn from the builder's
 * current (even unsaved) state. Read-only: nothing is submitted. The learner
 * page itself has no preview mode for admins yet (reported), so the preview
 * lives here and reuses the learner's 1–5 scale control.
 */
export default function LearnerPreview({ form, onClose }) {
    const panelRef = useRef(null);
    const closeRef = useRef(null);
    useScrollLock(true);
    useFocusTrap(panelRef, { initialFocusRef: closeRef });
    const numbers = numbering(form);

    useEffect(() => {
        const onKey = (event) => {
            if (event.key === 'Escape') onClose();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [onClose]);

    return (
        <Portal>
            <div ref={panelRef} role="dialog" aria-modal="true" aria-label={q.previewStrip} className="fixed inset-0 z-50 flex flex-col overflow-y-auto bg-canvas">
                <div className="sticky top-0 z-10 flex min-h-12 items-center gap-3 bg-ink px-4 py-2 text-on-inverse sm:px-8">
                    <Eye aria-hidden="true" size={20} className="shrink-0" />
                    <p className="m-0 min-w-0 flex-1 text-body font-medium">{q.previewStrip}</p>
                    <Button ref={closeRef} variant="secondary" size="sm" leadingIcon={X} onClick={onClose}>
                        {q.previewClose}
                    </Button>
                </div>
                <div className="mx-auto w-full max-w-[720px] px-4 py-8 sm:py-10">
                    <form onSubmit={(event) => event.preventDefault()} className="flex flex-col gap-6 rounded-card border border-line bg-surface p-6 shadow-elev-sm sm:p-8">
                        <h2 className="m-0 text-h3 text-ink">{form.title.trim() || q.previewUntitled}</h2>
                        {form.sections.map((section) => (
                            <fieldset key={section.key} className="m-0 flex min-w-0 flex-col gap-6 border-0 p-0">
                                {section.title.trim() ? <legend className="mb-2 p-0 text-body-lg font-semibold text-ink">{section.title.trim()}</legend> : null}
                                {section.questions.map((question) => {
                                    const n = numbers.get(question.key);
                                    const labelId = `preview-${question.key}`;
                                    return (
                                        <div key={question.key} className="flex flex-col gap-3">
                                            <p id={labelId} className="m-0 text-body-lg font-medium text-ink">
                                                {n}. {question.text.trim() || q.previewNoQuestion}
                                                {question.required ? (
                                                    <span aria-hidden="true" className="ml-1 text-danger-ink">
                                                        *
                                                    </span>
                                                ) : null}
                                            </p>
                                            {question.type === 'SCALE' ? (
                                                <ScaleInput name={labelId} value={null} onChange={() => {}} minLabel={question.scaleMinLabel} maxLabel={question.scaleMaxLabel} labelledBy={labelId} />
                                            ) : null}
                                            {question.type === 'CHOICE' ? (
                                                <div role="radiogroup" aria-labelledby={labelId} className="flex flex-col gap-3">
                                                    {question.options.map((option, i) => (
                                                        <label key={option.key} className="inline-flex cursor-pointer items-center gap-2 text-body text-ink">
                                                            <input type="radio" name={labelId} className={cx('m-0 size-4 accent-brand')} />
                                                            {option.label.trim() || q.optionLabel(i + 1)}
                                                        </label>
                                                    ))}
                                                </div>
                                            ) : null}
                                            {question.type === 'TEXT' ? <Textarea rows={3} aria-labelledby={labelId} placeholder={q.previewAnswer} /> : null}
                                        </div>
                                    );
                                })}
                            </fieldset>
                        ))}
                        <div>
                            <Button type="submit" size="lg" pill disabled>
                                {q.previewSubmit}
                            </Button>
                        </div>
                    </form>
                </div>
            </div>
        </Portal>
    );
}
