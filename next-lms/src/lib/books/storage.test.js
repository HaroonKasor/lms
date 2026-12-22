import { imageContentType, inspectPdf, isPdfMagic, imageExtension } from './storage';

function pdf(pageCount = 1) { return Buffer.from(`%PDF-1.4\n${Array.from({ length: pageCount }, () => '<< /Type /Page >>').join('\n')}\n%%EOF`); }

test('rejects non-PDF magic bytes', () => expect(() => inspectPdf(Buffer.from('not a PDF'))).toThrow('PDF'));
test('counts lexical PDF pages without executing content', () => expect(inspectPdf(pdf(2)).pageCount).toBe(2));
test('rejects detectable encrypted PDFs', () => expect(() => inspectPdf(Buffer.concat([pdf(), Buffer.from('/Encrypt')]))).toThrow('เข้ารหัส'));
test('recognises allowed cover magic bytes', () => { expect(isPdfMagic(pdf())).toBe(true); expect(imageExtension(Buffer.from([0xff, 0xd8, 0xff]))).toBe('jpg'); expect(imageExtension(Buffer.from('bad'))).toBeNull(); });
test('uses the verified cover magic bytes for its response content type', () => { expect(imageContentType(Buffer.from([137,80,78,71,13,10,26,10]))).toBe('image/png'); expect(imageContentType(Buffer.from('not-image'))).toBeNull(); });

describe('QA round 3 N12: /Encrypt is found anywhere, not only in the last 1 MiB', () => {
  const big = (marker) => Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.from(marker), Buffer.alloc(2 * 1024 * 1024, 0x20), Buffer.from('\n<< /Type /Page >>\n%%EOF')]);
  test('an /Encrypt dictionary 2 MiB before the end is rejected', () => expect(() => inspectPdf(big('trailer << /Encrypt 5 0 R >>'))).toThrow('เข้ารหัส'));
  test('a #xx-escaped name is rejected too', () => expect(() => inspectPdf(big('<< /Encr#79pt 5 0 R >>'))).toThrow('เข้ารหัส'));
  test('the streaming file check scans the whole file', async () => {
    const fsMod = await import('node:fs');
    const os = await import('node:os');
    const pathMod = await import('node:path');
    const { inspectPdfFile } = await import('./storage');
    const file = pathMod.join(os.tmpdir(), `n12-${process.pid}.pdf`);
    fsMod.writeFileSync(file, big('trailer << /Encrypt 5 0 R >>'));
    try { await expect(inspectPdfFile(file, 0)).rejects.toMatchObject({ code: 'ENCRYPTED_PDF' }); } finally { fsMod.unlinkSync(file); }
  });
  test('an unencrypted large PDF still passes', () => expect(inspectPdf(big('%comment')).pageCount).toBe(1));
});
