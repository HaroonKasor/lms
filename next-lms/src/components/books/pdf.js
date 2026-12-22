// pdf.js (pdfjs-dist 6.4.299, Apache-2.0) loaded only inside the reader.
//
// The file is read with HTTP Range requests from /api/books/:id/file (the API
// answers 206 for one byte range): disableStream + disableAutoFetch make
// pdf.js fetch only the chunks the pages on screen need, rangeChunkSize sets
// how much each request asks for (pdf.js API: getDocument parameters).
// isEvalSupported:false keeps pdf.js from compiling font programs with eval.

let lib = null;

async function loadPdfjs() {
    if (!lib) {
        lib = await import('pdfjs-dist');
        lib.GlobalWorkerOptions.workerSrc = new URL('pdfjs-dist/build/pdf.worker.min.mjs', import.meta.url).toString();
    }
    return lib;
}

/** Opens the document; resolves to the PDFDocumentProxy. `task.destroy()` cancels. */
export async function openPdf(url) {
    const pdfjs = await loadPdfjs();
    const task = pdfjs.getDocument({
        url,
        withCredentials: true,
        disableStream: true,
        disableAutoFetch: true,
        rangeChunkSize: 64 * 1024,
        isEvalSupported: false,
        enableXfa: false,
    });
    return task;
}

/** Outline → [{ title, page, depth }] with page numbers resolved (empty when the file has none). */
export async function readOutline(doc, limit = 300) {
    const outline = await doc.getOutline().catch(() => null);
    if (!Array.isArray(outline)) return [];
    const flat = [];
    const walk = async (items, depth) => {
        for (const item of items) {
            if (flat.length >= limit) return;
            let page = null;
            try {
                const dest = typeof item.dest === 'string' ? await doc.getDestination(item.dest) : item.dest;
                if (Array.isArray(dest) && dest[0]) page = (await doc.getPageIndex(dest[0])) + 1;
            } catch {
                page = null;
            }
            const title = String(item.title || '').trim().slice(0, 200);
            if (title) flat.push({ title, page, depth });
            if (Array.isArray(item.items) && item.items.length) await walk(item.items, Math.min(depth + 1, 3));
        }
    };
    await walk(outline, 0);
    return flat;
}
