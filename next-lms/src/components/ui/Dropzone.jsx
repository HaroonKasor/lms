'use client';

import { useCallback, useId, useRef, useState } from 'react';
import { CloudUpload, FileQuestion, FileText, X } from 'lucide-react';
import Button from './Button';
import { FieldError, Label } from './Field';
import { ProgressBar } from './Progress';
import { cx, colorTransition } from './cx';
import { formatBytes } from './format';
import { t } from './strings';

/**
 * File picker with drag and drop (Figma Admin v2/Dropzone 541:19909):
 * idle = dashed box radius 20 on bg/subtle; uploading = file row with a
 * progress bar; error = 2px red box + inline error line.
 *
 * - The real <input type="file"> stays in the tab order (Enter / Space open
 *   the browser picker); the box is its label, so click and drop also work.
 * - `accept` (".zip,image/*") and `maxSize` (bytes) are checked here only to
 *   give fast feedback; the server must validate again.
 * - Images get a local preview thumbnail (object URL, revoked on change).
 * - Upload progress is driven by the parent through `progress` (0–100).
 * - Optional copy: `prompt` replaces "ลากไฟล์มาวาง หรือ" (e.g. "ลากรูปมาวาง หรือ"),
 *   `tooLargeLabel` / `wrongTypeLabel` replace "ตรวจไม่ผ่าน" on a rejected file row
 *   (e.g. "ใหญ่เกินกำหนด"), `labelHidden` keeps the label for screen readers only.
 * - A limit that is a whole number of MB reads "5 MB", not "5.0 MB".
 */

/** `maxSize` for people: whole MB stay whole ("5 MB"); anything else as formatBytes. */
export function formatLimit(bytes) {
    const n = Number(bytes) || 0;
    const mb = 1024 * 1024;
    return n >= mb && n % mb === 0 ? `${n / mb} MB` : formatBytes(n);
}

export function matchesAccept(file, accept) {
    if (!accept) return true;
    const name = (file.name || '').toLowerCase();
    const type = (file.type || '').toLowerCase();
    return accept
        .split(',')
        .map((s) => s.trim().toLowerCase())
        .filter(Boolean)
        .some((rule) => {
            if (rule.startsWith('.')) return name.endsWith(rule);
            if (rule.endsWith('/*')) return type.startsWith(rule.slice(0, -1));
            return type === rule;
        });
}

export default function Dropzone({
    label,
    required = false,
    accept,
    acceptLabel,
    maxSize,
    limitText,
    file: fileProp,
    onFileChange,
    progress,
    error: serverError,
    onCancel,
    disabled = false,
    name,
    className,
    prompt,
    tooLargeLabel,
    wrongTypeLabel,
    labelHidden = false,
}) {
    const inputId = useId();
    const errorId = `${inputId}-error`;
    const inputRef = useRef(null);
    const isControlled = fileProp !== undefined;
    const [innerFile, setInnerFile] = useState(null);
    const [localError, setLocalError] = useState(null);
    const [rejected, setRejected] = useState(null);
    const [rejectCause, setRejectCause] = useState(null);
    const [dragging, setDragging] = useState(false);
    const file = isControlled ? fileProp : innerFile;
    const error = localError || serverError || null;
    const shownFile = rejected || file;
    const uploading = typeof progress === 'number' && progress < 100 && !error;

    // Image preview through an object URL, revoked when the file changes or
    // the thumbnail unmounts (React 19 ref cleanup).
    const isImage = Boolean(file) && String(file.type).startsWith('image/') && typeof URL.createObjectURL === 'function';
    const previewRef = useCallback(
        (img) => {
            if (!img || !file) return undefined;
            const url = URL.createObjectURL(file);
            img.src = url;
            return () => URL.revokeObjectURL(url);
        },
        [file],
    );

    const take = (picked) => {
        if (!picked) return;
        if (!matchesAccept(picked, accept)) {
            setRejected(picked);
            setRejectCause('type');
            setLocalError(t.dropWrongType(acceptLabel || accept));
            return;
        }
        if (maxSize && picked.size > maxSize) {
            setRejected(picked);
            setRejectCause('size');
            setLocalError(t.dropTooLarge(formatLimit(maxSize)));
            return;
        }
        setRejected(null);
        setRejectCause(null);
        setLocalError(null);
        if (!isControlled) setInnerFile(picked);
        onFileChange?.(picked);
    };

    const clear = () => {
        setRejected(null);
        setRejectCause(null);
        setLocalError(null);
        if (!isControlled) setInnerFile(null);
        onFileChange?.(null);
        if (inputRef.current) inputRef.current.value = '';
    };

    const openPicker = () => inputRef.current?.click();

    const input = (
        <input
            ref={inputRef}
            id={inputId}
            type="file"
            name={name}
            accept={accept}
            disabled={disabled || undefined}
            // Once a file is shown, its own buttons take over; keep one tab stop.
            tabIndex={shownFile ? -1 : undefined}
            aria-invalid={error ? true : undefined}
            aria-describedby={error ? errorId : undefined}
            onChange={(event) => take(event.target.files?.[0])}
            className="peer sr-only"
        />
    );

    const dropHandlers = disabled
        ? {}
        : {
              onDragEnter: (event) => {
                  event.preventDefault();
                  setDragging(true);
              },
              onDragOver: (event) => {
                  event.preventDefault();
                  event.dataTransfer.dropEffect = 'copy';
              },
              onDragLeave: (event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setDragging(false);
              },
              onDrop: (event) => {
                  event.preventDefault();
                  setDragging(false);
                  take(event.dataTransfer.files?.[0]);
              },
          };

    let body;
    if (!shownFile) {
        body = (
            <label
                htmlFor={inputId}
                {...dropHandlers}
                className={cx(
                    'flex w-full flex-col items-center justify-center gap-2 rounded-field-multi border border-dashed p-6 text-center',
                    colorTransition,
                    'peer-focus-visible:outline-solid peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-focus',
                    disabled
                        ? 'cursor-not-allowed border-line bg-muted opacity-60'
                        : dragging
                          ? 'cursor-copy border-brand bg-brand-soft'
                          : 'cursor-pointer border-line-input bg-subtle ui-hover:border-brand ui-hover:bg-brand-soft/50',
                )}
            >
                <CloudUpload aria-hidden="true" size={28} className={dragging ? 'text-brand' : 'text-ink-icon'} />
                <span className="text-body text-ink">
                    {dragging ? (
                        t.dropActive
                    ) : (
                        <>
                            {prompt || t.dropPrompt} <span className="font-semibold text-brand-strong">{t.dropChoose}</span>
                        </>
                    )}
                </span>
                {limitText ? <span className="text-caption text-ink-3">{limitText}</span> : null}
            </label>
        );
    } else {
        const failed = Boolean(error);
        const pct = typeof progress === 'number' ? Math.round(progress) : null;
        body = (
            <div
                {...dropHandlers}
                className={cx(
                    'flex w-full items-center gap-3 rounded-field-multi bg-surface p-4',
                    failed ? 'border-2 border-danger-line' : dragging ? 'border border-brand bg-brand-soft' : 'border border-line',
                )}
            >
                <span
                    aria-hidden="true"
                    className={cx(
                        'inline-flex size-10 shrink-0 items-center justify-center overflow-hidden rounded-control-sm',
                        failed ? 'bg-danger-soft text-danger' : 'bg-brand-soft text-brand',
                    )}
                >
                    {isImage && !failed && !rejected ? (
                        <img ref={previewRef} alt="" className="size-full object-cover" />
                    ) : failed ? (
                        <FileQuestion size={20} />
                    ) : (
                        <FileText size={20} />
                    )}
                </span>
                <div className="flex min-w-0 flex-1 flex-col gap-1.5">
                    <div className="flex items-start gap-2">
                        <span className="min-w-0 flex-1 break-all text-body font-medium text-ink">{shownFile.name}</span>
                        {pct !== null && !failed ? (
                            <span className="shrink-0 text-body-sm font-medium text-brand-strong tabular-nums">{t.percent(pct)}</span>
                        ) : null}
                    </div>
                    {pct !== null && !failed ? <ProgressBar value={pct} label={t.dropUploading(shownFile.name, pct)} /> : null}
                    <span className={cx('text-caption', failed ? 'text-danger-ink' : 'text-ink-2')}>
                        {failed
                            ? `${formatBytes(shownFile.size)} · ${(rejected && rejectCause === 'size' && tooLargeLabel) || (rejected && rejectCause === 'type' && wrongTypeLabel) || t.dropFailed}`
                            : pct !== null && pct < 100
                              ? t.dropOf(formatBytes((shownFile.size * pct) / 100), formatBytes(shownFile.size))
                              : formatBytes(shownFile.size)}
                    </span>
                </div>
                {failed ? (
                    <Button size="sm" variant="secondary" onClick={openPicker} disabled={disabled}>
                        {t.dropReplace}
                    </Button>
                ) : uploading && onCancel ? (
                    <Button size="sm" variant="ghost" icon={X} aria-label={t.dropCancel} onClick={onCancel} />
                ) : (
                    <Button size="sm" variant="ghost" icon={X} aria-label={t.dropRemove(shownFile.name)} onClick={clear} disabled={disabled} />
                )}
            </div>
        );
    }

    return (
        <div className={cx('flex min-w-0 flex-col gap-1.5', className)}>
            {label ? (
                <Label htmlFor={inputId} required={required} className={labelHidden ? 'sr-only' : undefined}>
                    {label}
                </Label>
            ) : null}
            {input}
            {body}
            <FieldError id={error ? errorId : undefined}>{error}</FieldError>
        </div>
    );
}
