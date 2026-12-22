'use client';

import { useEffect, useRef } from 'react';
import { ArrowLeft, ArrowRight, Flag, Send, Timer } from 'lucide-react';
import { Button, Input, Select } from '@/components/ui';
import { cx, colorTransition, focusRing } from '@/components/ui/cx';
import { BRAND_TEXT_BUTTON } from '@/components/catalog/layoutClasses';
import { CARD } from './QuizIntro';
import { answeredCount, cellStatus, flaggedCount, formatClock } from './machine';
import { q } from './strings';

const CELL_LOOK = {
    answered: 'border border-brand bg-brand text-on-brand',
    current: 'border border-brand bg-brand-soft text-brand-strong ring-1 ring-inset ring-brand',
    flagged: 'border border-warn bg-warn-soft text-warn-ink',
    none: 'border border-line-input bg-surface text-ink-2 ui-hover:border-ink-3',
};

/** "เหลือเวลา 12:34" pill. Visual only; announcements go through the polite region. */
export function TimerPill({ seconds }) {
    const low = seconds !== null && seconds <= 60;
    return (
        <div
            className={cx(
                'inline-flex shrink-0 items-center gap-2 rounded-pill border px-4 py-2',
                low ? 'border-warn bg-warn-soft' : 'border-line bg-surface',
            )}
        >
            <Timer aria-hidden="true" size={20} className={low ? 'text-warn-icon' : 'text-ink-icon'} />
            <span className="text-caption text-ink-2">{q.timeLeft}</span>
            <span aria-hidden="true" className={cx('text-h4 tabular-nums', low ? 'text-warn-ink' : 'text-ink')}>
                {formatClock(seconds)}
            </span>
            <span className="sr-only">{q.timerLabel(formatClock(seconds))}</span>
        </div>
    );
}

function OptionCard({ name, option, checked, onSelect }) {
    return (
        <label
            className={cx(
                'flex cursor-pointer items-center gap-2 rounded-control-sm border p-4',
                colorTransition,
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus has-[:focus-visible]:outline-solid',
                checked ? 'border-brand bg-brand-soft ring-1 ring-inset ring-brand' : 'border-line-input bg-surface ui-hover:border-ink-3',
            )}
        >
            <input
                type="radio"
                name={name}
                checked={checked}
                onChange={onSelect}
                className={cx(
                    'm-0 size-4 shrink-0 cursor-pointer appearance-none rounded-pill border bg-surface outline-none',
                    checked ? 'border-[5px] border-brand' : 'border-line-input',
                )}
            />
            <span className="min-w-0 break-words text-body text-ink">{option.label}</span>
        </label>
    );
}

function CheckCard({ option, checked, onToggle }) {
    return (
        <label
            className={cx(
                'flex cursor-pointer items-center gap-2 rounded-control-sm border p-4',
                colorTransition,
                'has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-focus has-[:focus-visible]:outline-solid',
                checked ? 'border-brand bg-brand-soft ring-1 ring-inset ring-brand' : 'border-line-input bg-surface ui-hover:border-ink-3',
            )}
        >
            <input
                type="checkbox"
                checked={checked}
                onChange={onToggle}
                className={cx('m-0 size-4 shrink-0 cursor-pointer appearance-none rounded-tag border outline-none', checked ? 'border-[5px] border-brand' : 'border-line-input bg-surface')}
            />
            <span className="min-w-0 break-words text-body text-ink">{option.label}</span>
        </label>
    );
}

/**
 * The answer control for one question type. Single choice and true/false
 * are radio cards, multiple choice checkbox cards, fill-blank a text box,
 * matching one dropdown per left item (the shared Select).
 */
function AnswerInput({ quizId, question, index, headingId, value, onSelect }) {
    if (question.type === 'multiple_choice') {
        const picked = Array.isArray(value) ? value : [];
        return (
            <div role="group" aria-labelledby={headingId} className="flex flex-col gap-3 sm:gap-6">
                {question.options.map((option) => {
                    const checked = picked.includes(String(option.value));
                    return (
                        <CheckCard
                            key={`${index}-${option.value}`}
                            option={option}
                            checked={checked}
                            onToggle={() => onSelect(checked ? picked.filter((v) => v !== String(option.value)) : [...picked, String(option.value)])}
                        />
                    );
                })}
            </div>
        );
    }
    if (question.type === 'fill_blank') {
        return (
            <Input
                aria-labelledby={headingId}
                value={typeof value === 'string' ? value : ''}
                maxLength={500}
                placeholder={q.fillPlaceholder}
                onChange={(event) => onSelect(event.target.value)}
                autoComplete="off"
            />
        );
    }
    if (question.type === 'matching' && question.matching) {
        const pairs = value && typeof value === 'object' ? value : {};
        const options = question.matching.right.map((item) => ({ value: item.value, label: item.label }));
        return (
            <div role="group" aria-labelledby={headingId} className="flex flex-col gap-3">
                {question.matching.left.map((left) => (
                    <div key={left.value} className="grid items-center gap-2 sm:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] sm:gap-4">
                        <span id={`${headingId}-${left.value}`} className="break-words text-body text-ink">{left.label}</span>
                        <Select
                            aria-labelledby={`${headingId}-${left.value}`}
                            options={options}
                            value={pairs[left.value] ?? null}
                            placeholder={q.matchPlaceholder}
                            onChange={(next) => {
                                const updated = { ...pairs };
                                if (next) updated[left.value] = next;
                                else delete updated[left.value];
                                onSelect(updated);
                            }}
                        />
                    </div>
                ))}
            </div>
        );
    }
    if (question.type === 'unsupported') {
        return <p className="m-0 text-body text-ink-2">{q.unsupportedQuestion}</p>;
    }
    return (
        <div role="radiogroup" aria-labelledby={headingId} className="flex flex-col gap-3 sm:gap-6">
            {question.options.map((option, i) => (
                <OptionCard
                    key={`${index}-${i}`}
                    name={`quiz-${quizId}-q${index}`}
                    option={option}
                    checked={value !== undefined && String(value) === String(option.value)}
                    onSelect={() => onSelect(option.value)}
                />
            ))}
        </div>
    );
}

/** The current question (L1.2 left card). */
function QuestionCard({ quiz, questions, state, onSelect, onToggleFlag, onPrev, onNext, onSubmit }) {
    const headingRef = useRef(null);
    const question = questions[state.index];
    const flagged = Boolean(state.flags[state.index]);
    const last = state.index === state.total - 1;
    const headingId = `quiz-q-${state.index}`;

    // Move focus to the new question so keyboard and screen-reader users land on it.
    useEffect(() => {
        headingRef.current?.focus({ preventScroll: true });
    }, [state.index]);

    return (
        <section aria-labelledby={headingId} className={cx(CARD, 'flex min-w-0 flex-col gap-5 p-5 sm:gap-6 sm:p-8')}>
            <div className="flex items-center justify-between gap-3">
                <p className="m-0 text-body font-semibold text-brand-strong tabular-nums">{q.questionOf(state.index + 1, state.total)}</p>
                <button type="button" aria-pressed={flagged} onClick={onToggleFlag} className={cx(BRAND_TEXT_BUTTON, 'gap-2 max-sm:px-2 max-sm:text-body')}>
                    <Flag aria-hidden="true" size={18} className={flagged ? 'fill-warn text-warn-icon' : undefined} />
                    {flagged ? q.unflag : q.flag}
                </button>
            </div>
            <h2 ref={headingRef} id={headingId} tabIndex={-1} className="m-0 whitespace-pre-line break-words text-h3 text-ink outline-none">
                {question.text}
            </h2>
            {question.mediaUrl ? (
                <img src={question.mediaUrl} alt={q.mediaAlt(state.index + 1)} loading="lazy" className="block h-auto max-h-[360px] w-auto max-w-full rounded-control-sm border border-line-subtle object-contain" />
            ) : null}
            <AnswerInput quizId={quiz.id} question={question} index={state.index} headingId={headingId} value={state.answers[state.index]} onSelect={onSelect} />
            <div className="flex items-center justify-between gap-3 pt-1">
                {state.index > 0 ? (
                    <Button variant="secondary" size="lg" pill leadingIcon={ArrowLeft} onClick={onPrev}>
                        {q.prev}
                    </Button>
                ) : (
                    <span />
                )}
                {last ? (
                    <Button size="lg" pill leadingIcon={Send} onClick={onSubmit}>
                        {q.submit}
                    </Button>
                ) : (
                    <Button size="lg" pill leadingIcon={ArrowRight} onClick={onNext}>
                        {q.next}
                    </Button>
                )}
            </div>
        </section>
    );
}

function Swatch({ look }) {
    return <span aria-hidden="true" className={cx('size-4 shrink-0 rounded-[4px]', CELL_LOOK[look])} />;
}

/** L1.2 right card: question grid, legend, submit. */
function Navigator({ state, onGoto, onSubmit, submitting }) {
    const answered = answeredCount(state);
    return (
        <nav aria-labelledby="quiz-nav-title" className={cx(CARD, 'flex min-w-0 flex-col gap-4 p-5 sm:p-6')}>
            <h2 id="quiz-nav-title" className="m-0 text-h4 text-ink">
                {q.navigatorTitle}
            </h2>
            <ol className="m-0 grid w-fit list-none grid-cols-5 gap-2 p-0">
                {Array.from({ length: state.total }, (_, index) => {
                    const cell = cellStatus(state, index);
                    return (
                        <li key={index}>
                            <button
                                type="button"
                                onClick={() => onGoto(index)}
                                aria-current={cell.current ? 'step' : undefined}
                                aria-label={q.navItem(index + 1, cell.answered, cell.flagged, cell.current)}
                                className={cx(
                                    'inline-flex size-11 cursor-pointer items-center justify-center gap-0.5 rounded-tag text-body font-semibold tabular-nums',
                                    colorTransition,
                                    focusRing,
                                    CELL_LOOK[cell.look],
                                )}
                            >
                                {cell.flagged && !cell.current ? <Flag aria-hidden="true" size={12} className="shrink-0 text-warn-icon" /> : null}
                                {index + 1}
                            </button>
                        </li>
                    );
                })}
            </ol>
            <ul className="m-0 flex list-none flex-col gap-2 p-0 text-caption text-ink-2">
                <li className="flex items-center gap-2">
                    <Swatch look="answered" />
                    {q.legendAnswered(answered)}
                </li>
                <li className="flex items-center gap-2">
                    <Swatch look="none" />
                    {q.legendUnanswered(state.total - answered)}
                </li>
                <li className="flex items-center gap-2">
                    <Swatch look="flagged" />
                    {q.legendFlagged(flaggedCount(state))}
                </li>
            </ul>
            <hr className="m-0 border-0 border-t border-line-subtle" />
            <Button size="lg" pill block leadingIcon={Send} onClick={onSubmit} loading={submitting}>
                {submitting ? q.submitting : q.submit}
            </Button>
        </nav>
    );
}

/** L1.2 (278:111): one question at a time, navigator and timer. */
export default function QuizTaking({ quiz, questions, state, seconds, announcement, onSelect, onToggleFlag, onGoto, onPrev, onNext, onSubmit }) {
    const submitting = state.phase === 'submitting';
    return (
        <div className="flex flex-col gap-6">
            <div
                className={cx(
                    'flex items-center justify-between gap-3',
                    // Phones: keep the title and the clock in view while scrolling.
                    'max-lg:sticky max-lg:top-[68px] max-lg:z-20 max-lg:bg-canvas max-lg:py-2 max-sm:-mx-4 max-sm:px-4 sm:max-lg:-mx-10 sm:max-lg:px-10',
                )}
            >
                <h1 className="m-0 min-w-0 break-words text-h3 text-ink max-lg:truncate sm:text-h2">{quiz.title || q.pageTitle}</h1>
                {seconds !== null ? <TimerPill seconds={seconds} /> : null}
            </div>
            <p role="status" aria-live="polite" className="sr-only">
                {announcement}
            </p>
            <div className="grid items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
                <QuestionCard
                    quiz={quiz}
                    questions={questions}
                    state={state}
                    onSelect={onSelect}
                    onToggleFlag={onToggleFlag}
                    onPrev={onPrev}
                    onNext={onNext}
                    onSubmit={onSubmit}
                />
                <Navigator state={state} onGoto={onGoto} onSubmit={onSubmit} submitting={submitting} />
            </div>
        </div>
    );
}
