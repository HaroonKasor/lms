'use client';

import { useId, useRef, useState } from 'react';
import { CircleHelp, TriangleAlert, Trash2 } from 'lucide-react';
import Button from './Button';
import Field from './Field';
import Input from './Input';
import Modal from './Modal';
import { t } from './strings';

/**
 * Confirmation for a short, consequential decision (ui-design-rules §5):
 *
 *   [icon]  what will happen, how many        ← title states the decision
 *   ─────
 *    label   value                            ← details as a scannable list
 *   ─────
 *    ⚠ what cannot be undone                  ← separate box, not a sentence
 *                       [ยกเลิก] [ทำ N รายการ] ← confirm repeats the action
 *
 * `confirmText` adds a "type to confirm" gate (e.g. permanent delete).
 * `warningTone`: 'warning' (amber, default) or 'danger' (red box, Figma
 * B2.4 412:13065 Admin/Callout) for consequences that remove data.
 * `size`: Modal width, 'sm' 440 (default) or 'md' 560 (B2.4).
 * `onConfirm` may return a promise; the button shows loading until it settles.
 */
export default function ConfirmDialog({
    open,
    onCancel,
    onConfirm,
    title,
    details = [],
    warning,
    children,
    confirmLabel,
    cancelLabel = t.cancel,
    tone = 'default',
    warningTone = 'warning',
    size = 'sm',
    icon,
    confirmText,
    loading: loadingProp,
}) {
    // Safe default focus: the typed-confirm input, otherwise Cancel.
    const cancelRef = useRef(null);
    const inputRef = useRef(null);
    return (
        <Modal
            open={open}
            onClose={onCancel}
            title={title}
            tone={tone}
            size={size === 'md' ? 'md' : 'sm'}
            icon={icon || (tone === 'danger' ? Trash2 : CircleHelp)}
            dismissible={!loadingProp}
            initialFocusRef={confirmText ? inputRef : cancelRef}
        >
            <ConfirmBody
                cancelRef={cancelRef}
                inputRef={inputRef}
                onCancel={onCancel}
                onConfirm={onConfirm}
                details={details}
                warning={warning}
                warningTone={warningTone}
                confirmLabel={confirmLabel}
                cancelLabel={cancelLabel}
                tone={tone}
                confirmText={confirmText}
                loadingProp={loadingProp}
            >
                {children}
            </ConfirmBody>
        </Modal>
    );
}

function ConfirmBody({ cancelRef, inputRef, onCancel, onConfirm, details, warning, warningTone, confirmLabel, cancelLabel, tone, confirmText, loadingProp, children }) {
    const [typed, setTyped] = useState('');
    const [pending, setPending] = useState(false);
    const formId = useId();
    const loading = loadingProp ?? pending;
    const needsTyping = Boolean(confirmText);
    const matches = !needsTyping || typed.trim() === confirmText;

    const submit = async (event) => {
        event.preventDefault();
        if (!matches || loading) return;
        const result = onConfirm?.();
        if (result && typeof result.then === 'function') {
            setPending(true);
            try {
                await result;
            } finally {
                setPending(false);
            }
        }
    };

    return (
        <form id={formId} onSubmit={submit} className="flex flex-col gap-3">
            {/* Admin/DetailRow (138:304): 112px label column, 13px secondary label, 14px medium value. */}
            {details.length > 0 ? (
                <dl className="m-0 grid grid-cols-[minmax(auto,7rem)_minmax(0,1fr)] gap-3">
                    {details.map(({ label, value }) => (
                        <div key={label} className="contents">
                            <dt className="text-body-sm text-ink-2">{label}</dt>
                            <dd className="m-0 min-w-0 break-words text-body font-medium text-ink">{value}</dd>
                        </div>
                    ))}
                </dl>
            ) : null}

            {children}

            {warning ? (
                <div
                    className={
                        warningTone === 'danger'
                            ? 'flex items-start gap-2.5 rounded-tag border border-danger-line bg-danger-soft p-3 text-body-sm text-ink'
                            : 'flex items-start gap-2.5 rounded-panel border border-warn bg-warn-soft p-3 text-body-sm text-ink'
                    }
                >
                    <TriangleAlert aria-hidden="true" size={18} className={warningTone === 'danger' ? 'mt-px shrink-0 text-danger' : 'mt-px shrink-0 text-warn-icon'} />
                    <p className="m-0 min-w-0">{warning}</p>
                </div>
            ) : null}

            {needsTyping ? (
                <Field label={t.typeToConfirm(confirmText)} required>
                    <Input
                        ref={inputRef}
                        autoComplete="off"
                        spellCheck={false}
                        value={typed}
                        onChange={(event) => setTyped(event.target.value)}
                        disabled={loading}
                    />
                </Field>
            ) : null}

            {/* Footer lives in the form so Enter in the input submits it. */}
            <div className="-mx-6 -mb-5 mt-3 flex items-center justify-end gap-2 border-t border-line-subtle bg-subtle px-6 py-4 max-sm:pb-[max(1rem,env(safe-area-inset-bottom))] max-sm:[&>*]:flex-1">
                <Button ref={cancelRef} variant="secondary" onClick={onCancel} disabled={loading}>
                    {cancelLabel}
                </Button>
                <Button type="submit" variant={tone === 'danger' ? 'danger' : 'primary'} disabled={!matches} loading={loading}>
                    {confirmLabel}
                </Button>
            </div>
        </form>
    );
}
