'use client';

import { Fragment, useId, useRef, useState } from 'react';
import { Bold, Italic, Link2, List, ListOrdered } from 'lucide-react';
import Button from './Button';
import { useFieldControl } from './Field';
import { fieldBoxClasses } from './Input';
import Tabs, { Tab, TabList } from './Tabs';
import { cx } from './cx';
import { t } from './strings';
import { safeNextPath } from '@/components/course-detail/safeNext';

/**
 * Safe Markdown → React renderer for server text (help articles, course
 * descriptions). It never builds an HTML string and never uses
 * dangerouslySetInnerHTML: every piece of text becomes a React text node,
 * so "<script>" is shown as text. Links keep only http(s), mailto, tel and
 * same-site paths; anything else ("javascript:", "data:") renders as text.
 *
 * Supported: # ## ### headings, paragraphs (single newlines = line break),
 * - / * / 1. lists, > quotes, ``` code blocks, **bold**, *italic* / _italic_,
 * `code`, [text](url).
 */

export function safeHref(raw) {
    if (typeof raw !== 'string') return null;
    const url = raw.trim();
    // URL parsing ignores ASCII control characters and normalises backslashes.
    if (/[\u0000-\u001f\u007f\\]/.test(url)) return null;
    if (url.startsWith('/')) {
        const path = safeNextPath(url);
        return path && !path.startsWith('//') ? url : null;
    }
    if (/^https?:\/\//i.test(url)) {
        try {
            new URL(url);
            return url;
        } catch {
            return null;
        }
    }
    if (/^(mailto:|tel:)/i.test(url) || url.startsWith('#')) return url;
    return null;
}

const INLINE = /(\*\*([^*]+)\*\*|__([^_]+)__|\*([^*\s][^*]*)\*|_([^_\s][^_]*)_|`([^`]+)`|\[([^\]]+)\]\(([^)\s]+)\))/;

function renderInline(text, keyBase) {
    const out = [];
    let rest = text;
    let i = 0;
    while (rest) {
        const m = INLINE.exec(rest);
        if (!m) {
            out.push(rest);
            break;
        }
        if (m.index > 0) out.push(rest.slice(0, m.index));
        const key = `${keyBase}-${i}`;
        if (m[2] || m[3]) out.push(<strong key={key} className="font-semibold text-ink">{renderInline(m[2] || m[3], key)}</strong>);
        else if (m[4] || m[5]) out.push(<em key={key}>{renderInline(m[4] || m[5], key)}</em>);
        else if (m[6]) out.push(<code key={key} className="rounded-tag bg-muted px-1 py-0.5 font-code text-[0.9em] text-ink">{m[6]}</code>);
        else if (m[7]) {
            const href = safeHref(m[8]);
            if (href) {
                const external = /^https?:/i.test(href);
                out.push(
                    <a
                        key={key}
                        href={href}
                        className="font-medium text-brand-strong underline underline-offset-2 hover:text-ink"
                        {...(external ? { target: '_blank', rel: 'noopener noreferrer nofollow' } : {})}
                    >
                        {renderInline(m[7], key)}
                    </a>,
                );
            } else {
                out.push(m[0]);
            }
        }
        rest = rest.slice(m.index + m[0].length);
        i += 1;
    }
    return out;
}

function withBreaks(lines, keyBase) {
    return lines.map((line, i) => (
        <Fragment key={`${keyBase}-l${i}`}>
            {i > 0 ? <br /> : null}
            {renderInline(line, `${keyBase}-l${i}`)}
        </Fragment>
    ));
}

/** Split Markdown into simple blocks. */
export function parseBlocks(source) {
    const lines = String(source || '').replace(/\r\n?/g, '\n').split('\n');
    const blocks = [];
    let i = 0;
    while (i < lines.length) {
        const line = lines[i];
        if (!line.trim()) {
            i += 1;
            continue;
        }
        if (line.startsWith('```')) {
            const code = [];
            i += 1;
            while (i < lines.length && !lines[i].startsWith('```')) {
                code.push(lines[i]);
                i += 1;
            }
            i += 1;
            blocks.push({ type: 'code', text: code.join('\n') });
            continue;
        }
        const heading = /^(#{1,3})\s+(.*)$/.exec(line);
        if (heading) {
            blocks.push({ type: 'heading', level: heading[1].length, text: heading[2] });
            i += 1;
            continue;
        }
        if (/^\s*[-*]\s+/.test(line) || /^\s*\d+[.)]\s+/.test(line)) {
            const ordered = /^\s*\d+[.)]\s+/.test(line);
            const items = [];
            const re = ordered ? /^\s*\d+[.)]\s+(.*)$/ : /^\s*[-*]\s+(.*)$/;
            while (i < lines.length && re.test(lines[i])) {
                items.push(re.exec(lines[i])[1]);
                i += 1;
            }
            blocks.push({ type: ordered ? 'ol' : 'ul', items });
            continue;
        }
        if (line.startsWith('>')) {
            const quote = [];
            while (i < lines.length && lines[i].startsWith('>')) {
                quote.push(lines[i].replace(/^>\s?/, ''));
                i += 1;
            }
            blocks.push({ type: 'quote', lines: quote });
            continue;
        }
        const para = [];
        while (i < lines.length && lines[i].trim() && !/^(#{1,3}\s|```|>|\s*[-*]\s+|\s*\d+[.)]\s+)/.test(lines[i])) {
            para.push(lines[i]);
            i += 1;
        }
        blocks.push({ type: 'p', lines: para });
    }
    return blocks;
}

const HEADINGS = { 1: 'h2', 2: 'h3', 3: 'h4' };
const HEADING_CLASS = { 1: 'text-h3 text-ink', 2: 'text-h4 text-ink', 3: 'text-body-lg font-semibold text-ink' };

export function Markdown({ source, className }) {
    const blocks = parseBlocks(source);
    return (
        <div className={cx('flex min-w-0 flex-col gap-3 break-words text-body text-ink-2', className)}>
            {blocks.map((block, b) => {
                const key = `b${b}`;
                switch (block.type) {
                    case 'heading': {
                        // Page titles are h1; article headings start at h2.
                        const Tag = HEADINGS[block.level];
                        return (
                            <Tag key={key} className={cx('m-0 mt-2', HEADING_CLASS[block.level])}>
                                {renderInline(block.text, key)}
                            </Tag>
                        );
                    }
                    case 'ul':
                    case 'ol': {
                        const Tag = block.type;
                        return (
                            <Tag key={key} className={cx('m-0 flex flex-col gap-1 pl-6', block.type === 'ul' ? 'list-disc' : 'list-decimal')}>
                                {block.items.map((item, n) => (
                                    <li key={`${key}-${n}`}>{renderInline(item, `${key}-${n}`)}</li>
                                ))}
                            </Tag>
                        );
                    }
                    case 'quote':
                        return (
                            <blockquote key={key} className="m-0 border-l-2 border-line-strong pl-4 text-ink-2">
                                {withBreaks(block.lines, key)}
                            </blockquote>
                        );
                    case 'code':
                        return (
                            <pre key={key} className="m-0 overflow-x-auto rounded-control-sm bg-subtle p-3 font-code text-body-sm text-ink">
                                <code>{block.text}</code>
                            </pre>
                        );
                    default:
                        return (
                            <p key={key} className="m-0">
                                {withBreaks(block.lines, key)}
                            </p>
                        );
                }
            })}
        </div>
    );
}

const TOOLS = [
    { key: 'bold', label: t.rtBold, icon: Bold },
    { key: 'italic', label: t.rtItalic, icon: Italic },
    { key: 'list', label: t.rtList, icon: List },
    { key: 'numbered', label: t.rtNumbered, icon: ListOrdered },
    { key: 'link', label: t.rtLink, icon: Link2 },
];

/**
 * Small Markdown editor for admin descriptions: a real <textarea> (so it
 * still works as a plain field) with visible bold / italic / list / link
 * buttons and a preview tab. Emits Markdown through onChange(value).
 */
export function RichTextEditor({ id, value, defaultValue = '', onChange, rows = 8, maxLength, invalid, required, disabled, placeholder, className, 'aria-describedby': describedBy }) {
    const field = useFieldControl({ id, invalid, required, disabled, describedBy });
    const isControlled = value !== undefined;
    const [inner, setInner] = useState(defaultValue);
    const [mode, setMode] = useState('write');
    const text = isControlled ? value : inner;
    const areaRef = useRef(null);
    const toolbarId = useId();

    const set = (next, selStart, selEnd) => {
        if (!isControlled) setInner(next);
        onChange?.(next);
        requestAnimationFrame(() => {
            const el = areaRef.current;
            if (!el) return;
            el.focus();
            el.setSelectionRange(selStart, selEnd);
        });
    };

    const wrap = (mark, fallback) => {
        const el = areaRef.current;
        const start = el?.selectionStart ?? text.length;
        const end = el?.selectionEnd ?? text.length;
        const chosen = text.slice(start, end) || fallback;
        const next = text.slice(0, start) + mark + chosen + mark + text.slice(end);
        set(next, start + mark.length, start + mark.length + chosen.length);
    };

    const prefixLines = (ordered) => {
        const el = areaRef.current;
        const start = el?.selectionStart ?? text.length;
        const end = el?.selectionEnd ?? text.length;
        const lineStart = text.lastIndexOf('\n', start - 1) + 1;
        const block = text.slice(lineStart, end) || t.rtListItem;
        const lines = block.split('\n').map((l, i) => `${ordered ? `${i + 1}.` : '-'} ${l.replace(/^(\s*([-*]|\d+[.)])\s+)/, '')}`);
        const replaced = lines.join('\n');
        const next = text.slice(0, lineStart) + replaced + text.slice(end);
        set(next, lineStart, lineStart + replaced.length);
    };

    const link = () => {
        const el = areaRef.current;
        const start = el?.selectionStart ?? text.length;
        const end = el?.selectionEnd ?? text.length;
        const label = text.slice(start, end) || t.rtLinkText;
        const url = 'https://';
        const insert = `[${label}](${url})`;
        const next = text.slice(0, start) + insert + text.slice(end);
        const urlStart = start + label.length + 3;
        set(next, urlStart, urlStart + url.length);
    };

    const runTool = (key) => {
        if (key === 'bold') wrap('**', t.rtBold);
        else if (key === 'italic') wrap('*', t.rtItalic);
        else if (key === 'list') prefixLines(false);
        else if (key === 'numbered') prefixLines(true);
        else if (key === 'link') link();
    };

    return (
        <div className={cx('flex min-w-0 flex-col gap-2', className)}>
            <div className="flex flex-wrap items-center justify-between gap-2">
                <div role="toolbar" id={toolbarId} aria-label={t.rtToolbar} aria-controls={field.id} className="flex items-center gap-1">
                    {TOOLS.map((tool) => (
                        <Button
                            key={tool.key}
                            variant="ghost"
                            size="sm"
                            icon={tool.icon}
                            aria-label={tool.label}
                            title={tool.label}
                            disabled={field.disabled || mode !== 'write'}
                            onClick={() => runTool(tool.key)}
                        />
                    ))}
                </div>
                <Tabs value={mode} onValueChange={setMode} variant="segment" label={t.rtPreview}>
                    <TabList>
                        <Tab value="write">{t.rtWrite}</Tab>
                        <Tab value="preview">{t.rtPreview}</Tab>
                    </TabList>
                </Tabs>
            </div>
            {mode === 'write' ? (
                <textarea
                    ref={areaRef}
                    id={field.id}
                    rows={rows}
                    value={text}
                    maxLength={maxLength}
                    placeholder={placeholder}
                    required={field.required || undefined}
                    disabled={field.disabled || undefined}
                    aria-invalid={field.invalid || undefined}
                    aria-describedby={field.describedBy}
                    onChange={(event) => {
                        if (!isControlled) setInner(event.target.value);
                        onChange?.(event.target.value);
                    }}
                    className={cx(fieldBoxClasses({ invalid: field.invalid, disabled: field.disabled }), 'block min-h-[160px] resize-y rounded-field-multi px-4 py-2.5 font-code text-body-sm')}
                />
            ) : (
                <div className="min-h-[160px] rounded-field-multi border border-line bg-surface px-4 py-3">
                    {text.trim() ? <Markdown source={text} /> : <p className="m-0 text-body text-ink-3">{t.rtEmpty}</p>}
                </div>
            )}
        </div>
    );
}

export default Markdown;
