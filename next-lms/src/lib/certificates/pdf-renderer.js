import fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import prisma from '@/lib/prisma';
import qrcode from 'qrcode-generator';
import { DEFAULT_TEMPLATE_DATA, ensureDefaultCertificateTemplate } from '@/lib/certificates/templates';

const PRIVATE_CACHE_DIR = path.join(process.cwd(), 'private', 'certificates');
const ALLOWED_IMAGE_PREFIXES = ['/images/', 'private:certificate-templates/'];
function unavailable(cause) { const error = new Error('Chromium unavailable'); error.code = 'PDF_UNAVAILABLE'; error.cause = cause; return error; }
export function escapeHtml(value) { return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'); }
export function certificateVerifyUrl(code) { const base = String(process.env.APP_URL || process.env.NEXT_PUBLIC_APP_URL || '').replace(/\/$/, ''); return base ? `${base}/verify/${encodeURIComponent(code)}` : null; }
export function formatThaiBuddhistDate(value) { return new Intl.DateTimeFormat('th-TH-u-ca-buddhist', { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date(value)); }
export function formatCertificateNumber(pattern, number, issuedAt) { return String(pattern || '{number}').replace(/\{number\}/g, String(number || '')).replace(/\{year\}/g, String(new Date(issuedAt).getUTCFullYear() + 543)); }
async function imageDataUrl(value) { const source = String(value || ''); if (!ALLOWED_IMAGE_PREFIXES.some((prefix) => source.startsWith(prefix))) return ''; const relative = source.startsWith('private:') ? source.slice(8) : `public${source}`; const file = path.resolve(process.cwd(), relative); const root = path.resolve(process.cwd(), source.startsWith('private:') ? 'private' : 'public'); if (!file.startsWith(root + path.sep)) return ''; try { const bytes = await fs.readFile(file); const ext = path.extname(file).toLowerCase(); const mime = ext === '.png' ? 'image/png' : ext === '.jpg' || ext === '.jpeg' ? 'image/jpeg' : ''; return mime ? `data:${mime};base64,${bytes.toString('base64')}` : ''; } catch { return ''; } }
function resolveMinutes(course) { if (Number.isFinite(Number(course?.estimatedMinutes))) return Number(course.estimatedMinutes); return (course?.mediaCourse?.items || []).reduce((sum, item) => sum + Number(item?.mediaItem?.durationSec || 0) / 60, 0); }
function mapFields(fields, values, signatureUrl) { return Object.entries(fields || {}).map(([name, position]) => { const x = Math.round(Number(position.x || 0) * 10000) / 100; const y = Math.round(Number(position.y || 0) * 10000) / 100; const size = Math.max(10, Math.round(Number(position.size || 0.018) * 1000)); const width = Math.max(4, Math.round(Number(position.width || 0.16) * 100)); if (name === 'signature') return `<img class="signature" style="left:${x}%;top:${y}%;width:${width}%" src="${signatureUrl}" alt="">`; if (name === 'qr') return `<img class="qr" style="left:${x}%;top:${y}%;width:${width}%" src="${values.qr}" alt="QR verification">`; return `<div class="field ${escapeHtml(name)}" style="left:${x}%;top:${y}%;font-size:${size}px">${escapeHtml(values[name] || '')}</div>`; }).join(''); }
export async function getCertificateRenderData(certificateId) {
    const certificate = await prisma.certificate.findUnique({
        where: { id: certificateId },
        include: {
            enrollment: {
                include: {
                    courses: {
                        include: { certificateTemplate: true, mediaCourse: { include: { items: { include: { mediaItem: true } } } } },
                    },
                },
            },
            learningPath: {
                include: {
                    learning_path_courses: {
                        include: {
                            courses: { include: { mediaCourse: { include: { items: { include: { mediaItem: true } } } } } },
                        },
                    },
                },
            },
        },
    });
    if (!certificate || certificate.status !== 'issued') return null;
    // A path certificate the old issuer anchored to an enrolment must still
    // print the path, not the anchor course.
    const course = certificate.learningPathId ? null : certificate.enrollment?.courses;
    const pathRecord = certificate.learningPath;
    const minutes = course ? resolveMinutes(course) : (pathRecord?.learning_path_courses || []).reduce((total, item) => total + resolveMinutes(item.courses), 0);
    const template = course?.certificateTemplate || await ensureDefaultCertificateTemplate(prisma);
    const verifyUrl = certificateVerifyUrl(certificate.verifyCode);
    if (!verifyUrl) return null;
    return { certificate, template: template || DEFAULT_TEMPLATE_DATA, recipient: certificate.recipientName, course: course?.title || pathRecord?.title || '', issuedAt: certificate.issuedAt?.toISOString() || new Date().toISOString(), date: formatThaiBuddhistDate(certificate.issuedAt || new Date()), hours: Math.round((minutes / 60) * 100) / 100, verifyUrl, certificateNumber: certificate.verifyCode };
}
export async function renderCertificatePdfFromData(data) { const template = { ...DEFAULT_TEMPLATE_DATA, ...(data.template || {}) }; const background = await imageDataUrl(template.backgroundUrl); const signature = await imageDataUrl(template.signatureUrl); const qrCode = qrcode(0, 'M'); qrCode.addData(data.verifyUrl); qrCode.make(); const values = { recipient: data.recipient, course: data.course, date: data.date || formatThaiBuddhistDate(data.issuedAt), hours: template.showHours ? `${data.hours} ชั่วโมง` : '', certificateNumber: formatCertificateNumber(template.numberFormat, data.certificateNumber, data.issuedAt), signerName: template.signerName || '', signerTitle: template.signerTitle || '', qr: qrCode.createDataURL(4) }; const heading = template.headingText ? `<h1 class="heading">${escapeHtml(template.headingText)}</h1>` : ''; let playwright; try { playwright = await import('playwright-core'); } catch (cause) { throw unavailable(cause); } let browser; try { browser = await playwright.chromium.launch({ headless: true, executablePath: String(process.env.CHROMIUM_PATH || '').trim() || undefined }); const page = await browser.newPage({ viewport: { width: 1536, height: 1024 } }); await page.route('**/*', (route) => /^(data:|blob:|about:blank)$/.test(route.request().url()) ? route.continue() : route.abort()); await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>@page{size:A4 landscape;margin:0}html,body{margin:0;width:100%;height:100%;font-family:'Noto Sans Thai','Tahoma',sans-serif}.sheet{width:297mm;height:210mm;position:relative;overflow:hidden;background:#fff center/cover no-repeat${background ? ` url('${background}')` : ''}}.heading{position:absolute;top:8%;width:100%;text-align:center;color:#172554;font-size:30px}.field{position:absolute;transform:translate(-50%,-50%);text-align:center;color:#172554;white-space:nowrap}.recipient{font-weight:700}.signature,.qr{position:absolute;transform:translate(-50%,-50%);object-fit:contain;max-height:16%}</style></head><body><main class="sheet">${heading}${mapFields(template.fields, values, signature)}</main></body></html>`, { waitUntil: 'load' }); return Buffer.from(await page.pdf({ landscape: true, width: '297mm', height: '210mm', printBackground: true, preferCSSPageSize: true })); } catch (cause) { throw unavailable(cause); } finally { await browser?.close(); } }
function cachePath(certificateId, version) { return path.join(PRIVATE_CACHE_DIR, `${certificateId}-v${version}.pdf`); }
export async function renderCertificatePdf(certificateId, { render = renderCertificatePdfFromData } = {}) {
    const data = await getCertificateRenderData(certificateId);
    if (!data) throw unavailable();
    const version = Number(data.template?.version || 1);
    const file = cachePath(certificateId, version);
    try {
        return await fs.readFile(file);
    } catch (error) {
        if (error?.code !== 'ENOENT') throw error;
    }

    const pdf = await render(data);
    await fs.mkdir(PRIVATE_CACHE_DIR, { recursive: true });
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
        await fs.writeFile(temporary, pdf, { flag: 'wx' });
        await fs.rename(temporary, file);
    } catch (error) {
        await fs.rm(temporary, { force: true }).catch(() => {
            console.error('[certificate/pdf] cache cleanup failed');
        });
        throw error;
    }

    await prisma.certificate.update({
        where: { id: certificateId },
        data: { certificateUrl: `private:certificates/${certificateId}-v${version}.pdf`, templateVersion: version },
    });
    return pdf;
}
