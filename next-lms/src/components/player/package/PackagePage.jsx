'use client';

import { useId, useState } from 'react';
import { CircleCheck, CircleX } from 'lucide-react';
import { Button, ErrorState, Markdown, cx } from '@/components/ui';
import { colorTransition } from '@/components/ui/cx';
import { decodeEntities, packageImageUrl, segments, splitTitle } from './markdown';
import { pk } from './strings';

/** Page title for lists: the "# …" line, or a fallback by type. */
export function pageTitle(page) {
    const { title } = splitTitle(page?.markdown);
    return title || (page?.type === 'quiz' ? pk.quizPage : pk.untitledPage);
}

function Body({ packageId, body }) {
    return segments(body, packageId).map((part, index) =>
        part.type === 'image' ? (
            <figure key={`img-${index}`} className="m-0 flex flex-col gap-2">
                <img src={packageImageUrl(packageId, part.ref)} alt={part.caption} loading="lazy" decoding="async" className="w-full rounded-control bg-muted object-contain" />
                {part.caption ? <figcaption className="text-caption text-ink-3">{part.caption}</figcaption> : null}
            </figure>
        ) : (
            <Markdown key={`md-${index}`} source={part.text} />
        ),
    );
}

function Question({ question, value, onChange, disabled, result }) {
    const name = useId();
    const multi = question.type === 'multi';
    const picked = new Set(value || []);
    const toggle = (option) => {
        if (disabled) return;
        if (multi) onChange(picked.has(option) ? [...picked].filter((x) => x !== option) : [...picked, option]);
        else onChange([option]);
    };
    return (
        <fieldset className="m-0 flex min-w-0 flex-col gap-3 border-0 p-0">
            <legend className="mb-3 p-0 text-body font-semibold text-ink">{decodeEntities(question.question)}</legend>
            {(question.options || []).map((option) => {
                const checked = picked.has(option);
                return (
                    <label
                        key={option}
                        className={cx(
                            'flex min-h-12 items-center gap-3 rounded-control border bg-surface px-4 py-3 text-body text-ink',
                            colorTransition,
                            checked ? 'border-brand ring-1 ring-brand bg-brand-soft/40' : 'border-line-input',
                            disabled ? 'cursor-default' : 'cursor-pointer ui-hover:border-ink-3',
                        )}
                    >
                        <input
                            type={multi ? 'checkbox' : 'radio'}
                            name={name}
                            value={option}
                            checked={checked}
                            disabled={disabled}
                            onChange={() => toggle(option)}
                            className="size-4 shrink-0 accent-[var(--color-brand,#1570ef)]"
                        />
                        <span className="min-w-0 break-words">{decodeEntities(option)}</span>
                    </label>
                );
            })}
            {result ? (
                <div
                    role="status"
                    className={cx(
                        'flex items-start gap-2.5 rounded-control border p-3 text-body-sm',
                        result.correct ? 'border-success bg-success-soft text-success-ink' : 'border-danger-line bg-danger-soft text-danger-ink',
                    )}
                >
                    {result.correct ? <CircleCheck aria-hidden="true" size={18} className="mt-px shrink-0 text-success" /> : <CircleX aria-hidden="true" size={18} className="mt-px shrink-0 text-danger" />}
                    <span className="flex min-w-0 flex-col gap-0.5">
                        <span className="font-semibold">{result.correct ? pk.correct : pk.incorrect}</span>
                        {result.feedback ? <span className="text-ink">{decodeEntities(result.feedback)}</span> : null}
                    </span>
                </div>
            ) : null}
        </fieldset>
    );
}

/**
 * One package page (Figma L9.2 content card): "# title", Markdown body with
 * the package's own images, then the quiz box. `onCheck(answers)` grades on
 * the server and resolves to { feedback: [{ questionId, correct, feedback }] }
 * or null; once checked the answers lock: only the first answer counts.
 * Without `onCheck` (admin preview) the quiz is shown read-only.
 */
export default function PackagePage({ packageId, page, onCheck, checked: checkedProp = null, className }) {
    const { title, body } = splitTitle(page?.markdown);
    const questions = Array.isArray(page?.questions) ? page.questions : [];
    const [answers, setAnswers] = useState({});
    const [checked, setChecked] = useState(checkedProp);
    const [pending, setPending] = useState(false);
    const [busyMessage, setBusyMessage] = useState(null);
    const complete = questions.length > 0 && questions.every((q) => (answers[String(q.id)] || []).length > 0);
    const results = new Map((checked?.feedback || []).map((row) => [String(row.questionId), row]));

    const submit = async (event) => {
        event.preventDefault();
        if (!onCheck || !complete || pending || checked) return;
        setPending(true);
        try {
            const outcome = await onCheck(answers);
            if (outcome?.error) setBusyMessage(outcome.error);
            else if (outcome) {
                setBusyMessage(null);
                setChecked(outcome);
            }
        } finally {
            setPending(false);
        }
    };

    return (
        <article className={cx('flex min-w-0 flex-col gap-5 rounded-card border border-line bg-surface p-8 max-sm:p-5', className)}>
            <h2 className="m-0 break-words text-h2 text-ink">{title || pageTitle(page)}</h2>
            <Body packageId={packageId} body={body} />
            {questions.length ? (
                <form onSubmit={submit} className="flex flex-col gap-5 rounded-panel border border-line bg-subtle p-5 max-sm:p-4">
                    <p className="m-0 text-caption font-medium text-ink-3">{pk.quizLabel}</p>
                    {questions.map((question) => (
                        <Question
                            key={question.id}
                            question={question}
                            value={answers[String(question.id)]}
                            disabled={!onCheck || Boolean(checked) || pending || Boolean(busyMessage)}
                            result={results.get(String(question.id))}
                            onChange={(next) => setAnswers((prev) => ({ ...prev, [String(question.id)]: next }))}
                        />
                    ))}
                    {busyMessage && !checked ? (
                        // The answer may already be stored on the server, so the inputs stay locked and ลองใหม่ resubmits the same answers.
                        <div className="[&>div]:px-0 [&>div]:py-0 [&>div]:justify-start">
                            <ErrorState title={pk.busyTitle} message={busyMessage} retryLabel={pk.retry} onRetry={pending ? undefined : submit} />
                        </div>
                    ) : null}
                    {checked ? (
                        <p className="m-0 text-body-sm text-ink-2">{pk.firstAnswerCounts}</p>
                    ) : busyMessage ? null : (
                        <div>
                            <Button type="submit" pill disabled={!onCheck || !complete} loading={pending}>
                                {pk.check}
                            </Button>
                        </div>
                    )}
                </form>
            ) : null}
        </article>
    );
}
