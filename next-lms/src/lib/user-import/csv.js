const FORMULA_PREFIX = /^[=+@\-\t\r]/;

export function isFormulaCell(value) {
    return FORMULA_PREFIX.test(String(value ?? ''));
}

export function escapeCsvCell(value) {
    const text = String(value ?? '');
    const safe = isFormulaCell(text) ? `'${text}` : text;
    return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function toCsv(rows) {
    return `\uFEFF${rows.map((row) => row.map(escapeCsvCell).join(',')).join('\r\n')}\r\n`;
}

function stripBom(text) {
    return text.charCodeAt(0) === 0xFEFF ? text.slice(1) : text;
}

export function parseCsvText(text) {
    const source = stripBom(String(text ?? ''));
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    let rowStartLine = 1;
    let line = 1;

    for (let index = 0; index < source.length; index += 1) {
        const char = source[index];
        if (quoted) {
            if (char === '"') {
                if (source[index + 1] === '"') {
                    field += '"';
                    index += 1;
                } else {
                    quoted = false;
                }
            } else {
                field += char;
                if (char === '\n') line += 1;
            }
            continue;
        }

        if (char === '"') {
            if (field.length === 0) quoted = true;
            else field += char;
        } else if (char === ',') {
            row.push(field);
            field = '';
        } else if (char === '\r' || char === '\n') {
            if (char === '\r' && source[index + 1] === '\n') index += 1;
            row.push(field);
            if (row.some((cell) => cell !== '')) rows.push({ values: row, line: rowStartLine });
            row = [];
            field = '';
            line += 1;
            rowStartLine = line;
        } else {
            field += char;
        }
    }

    if (quoted) {
        const error = new Error('Unclosed quoted CSV field');
        error.code = 'INVALID_CSV';
        throw error;
    }
    if (field.length > 0 || row.length > 0) {
        row.push(field);
        if (row.some((cell) => cell !== '')) rows.push({ values: row, line: rowStartLine });
    }
    return rows;
}

export async function decodeCsvFile(file) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    // UTF-16/32 byte-order marks: a wrong encoding, not a binary file (QA round 2 F19).
    if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes[0] === 0xfe && bytes[1] === 0xff)) {
        const error = new Error('บันทึกไฟล์เป็น CSV UTF-8 แล้วลองใหม่');
        error.code = 'INVALID_ENCODING';
        throw error;
    }
    if (bytes.includes(0)) {
        const error = new Error('Binary files are not supported');
        error.code = 'INVALID_FILE';
        throw error;
    }
    let text;
    try {
        text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
        const error = new Error('บันทึกไฟล์เป็น CSV UTF-8 แล้วลองใหม่');
        error.code = 'INVALID_ENCODING';
        throw error;
    }
    return { bytes, text };
}
