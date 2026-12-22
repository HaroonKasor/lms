'use client';

import { useMemo } from 'react';
import qrcode from 'qrcode-generator';
import { Download } from 'lucide-react';
import Button from './Button';
import { cx } from './cx';
import { t } from './strings';

// qrcode-generator 1.4.4 (MIT, no dependencies). Text is encoded as UTF-8
// so Thai survives; URLs are ASCII anyway.
qrcode.stringToBytes = qrcode.stringToBytesFuncs['UTF-8'];

const QUIET = 4; // modules of white border, as the QR spec asks

/** Build the module matrix, or null when the text does not fit a QR code. */
export function qrMatrix(value, level = 'M') {
    try {
        const qr = qrcode(0, level);
        qr.addData(String(value), 'Byte');
        qr.make();
        const n = qr.getModuleCount();
        return Array.from({ length: n }, (_, r) => Array.from({ length: n }, (_, c) => qr.isDark(r, c)));
    } catch {
        return null;
    }
}

function matrixToPath(matrix) {
    let d = '';
    matrix.forEach((row, r) => {
        row.forEach((dark, c) => {
            if (dark) d += `M${c + QUIET} ${r + QUIET}h1v1h-1z`;
        });
    });
    return d;
}

function downloadPng(matrix, size, fileName) {
    const total = matrix.length + QUIET * 2;
    const scale = Math.max(1, Math.floor(size / total));
    const canvas = document.createElement('canvas');
    canvas.width = total * scale;
    canvas.height = total * scale;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#0b0e14';
    matrix.forEach((row, r) =>
        row.forEach((dark, c) => {
            if (dark) ctx.fillRect((c + QUIET) * scale, (r + QUIET) * scale, scale, scale);
        }),
    );
    canvas.toBlob((blob) => {
        if (!blob) return;
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
    }, 'image/png');
}

/**
 * QR code drawn as SVG paths (no HTML injection), with an optional
 * download-as-PNG button (rendered at ~1024px for print).
 */
export default function QRCode({ value, size = 160, label, level = 'M', downloadName = 'qr-code.png', showDownload = true, className }) {
    const matrix = useMemo(() => (value ? qrMatrix(value, level) : null), [value, level]);

    if (!matrix) {
        return value ? <p className="m-0 text-body-sm text-danger-ink">{t.qrTooLong}</p> : null;
    }

    const total = matrix.length + QUIET * 2;
    return (
        <div className={cx('inline-flex flex-col items-center gap-3', className)}>
            <svg
                role="img"
                aria-label={label || t.qrLabel(value)}
                width={size}
                height={size}
                viewBox={`0 0 ${total} ${total}`}
                shapeRendering="crispEdges"
                className="rounded-control-sm border border-line bg-surface"
            >
                <rect width={total} height={total} fill="#ffffff" />
                <path d={matrixToPath(matrix)} fill="#0b0e14" />
            </svg>
            {showDownload ? (
                <Button size="sm" variant="secondary" leadingIcon={Download} onClick={() => downloadPng(matrix, 1024, downloadName)}>
                    {t.qrDownload}
                </Button>
            ) : null}
        </div>
    );
}
