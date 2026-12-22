// QR via qrcode-generator (already a dependency, MIT) through the shared matrix helper.
import { qrMatrix } from '@/components/ui/QRCode';
import { TEXTURE_HEIGHT, TEXTURE_WIDTH, getBackLayout } from './certificate3dHelpers';

const THAI_FONT = '"Anuphan", "Noto Sans Thai", "Noto Sans", Tahoma, sans-serif';
const MONO_FONT = '"Geist Mono", "SFMono-Regular", Consolas, "Courier New", monospace';
const WORD_FONT = '"Outfit", "Inter", "Segoe UI", Arial, sans-serif';
// Design tokens: brand-strong, ink, ink-2, brand-line.
const BRAND = '#175cd3';
const INK = '#0b0e14';
const MUTED = '#525a6b';
const FRAME = '#84caff';

/** The GoSkillUp lockup: the Figma GSU/Mark asset (/brand/gsu-mark.svg) + wordmark. */
async function drawMark(ctx, { cx, cy, size }) {
    const markSize = size * 1.6;
    const gap = size * 0.4;
    const text = 'GoSkillUp';
    ctx.font = `700 ${Math.round(size * 1.05)}px ${WORD_FONT}`;
    const left = cx - (markSize + gap + ctx.measureText(text).width) / 2;
    try {
        const img = new Image();
        img.src = '/brand/gsu-mark.svg';
        await img.decode();
        ctx.drawImage(img, left, cy - markSize / 2, markSize, markSize);
    } catch {
        // The wordmark alone still names the issuer.
    }
    ctx.fillStyle = INK;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, left + markSize + gap, cy);
}

/**
 * Draws the certificate back (QR + code + date) onto a canvas.
 * Resolves with the canvas once fonts are ready and the QR is drawn.
 */
export async function drawCertificateBack(canvas, { verifyUrl, code, issuedAt }) {
    canvas.width = TEXTURE_WIDTH;
    canvas.height = TEXTURE_HEIGHT;
    const ctx = canvas.getContext('2d');
    const layout = getBackLayout(TEXTURE_WIDTH, TEXTURE_HEIGHT);

    if (typeof document !== 'undefined' && document.fonts) {
        try {
            await Promise.all([
                document.fonts.load(`700 40px ${THAI_FONT}`, 'สแกนเพื่อตรวจสอบ'),
                document.fonts.load(`400 40px ${THAI_FONT}`, 'ออกให้เมื่อ'),
            ]);
            await document.fonts.ready;
        } catch {
            // Fall back to the system font stack.
        }
    }

    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, TEXTURE_WIDTH, TEXTURE_HEIGHT);

    const { inset, radius } = layout.border;
    ctx.strokeStyle = FRAME;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.roundRect(inset, inset, TEXTURE_WIDTH - inset * 2, TEXTURE_HEIGHT - inset * 2, radius);
    ctx.stroke();

    await drawMark(ctx, layout.mark);

    let target = String(verifyUrl);
    try {
        target = new URL(target, window.location.origin).toString(); // scannable: always absolute
    } catch {
        // keep as given
    }
    const matrix = qrMatrix(target, 'M');
    if (matrix) {
        const cell = layout.qr.size / matrix.length;
        ctx.fillStyle = INK;
        matrix.forEach((row, r) =>
            row.forEach((dark, c) => {
                if (dark) ctx.fillRect(layout.qr.x + c * cell, layout.qr.y + r * cell, Math.ceil(cell), Math.ceil(cell));
            }),
        );
    }

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';

    ctx.fillStyle = INK;
    ctx.font = `700 ${layout.scanLabel.fontSize}px ${THAI_FONT}`;
    ctx.fillText('สแกนเพื่อตรวจสอบ', layout.scanLabel.x, layout.scanLabel.y);

    ctx.fillStyle = BRAND;
    ctx.font = `600 ${layout.code.fontSize}px ${MONO_FONT}`;
    ctx.fillText(String(code), layout.code.x, layout.code.y);

    ctx.fillStyle = MUTED;
    ctx.font = `400 ${layout.issuedAt.fontSize}px ${THAI_FONT}`;
    ctx.fillText(`ออกให้เมื่อ ${issuedAt}`, layout.issuedAt.x, layout.issuedAt.y);

    return canvas;
}
