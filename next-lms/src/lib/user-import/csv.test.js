/** @jest-environment node */

jest.mock('@/lib/prisma', () => ({
    __esModule: true,
    default: {
        user: { findMany: jest.fn().mockResolvedValue([]) },
    },
}));
jest.mock('@/lib/server/group-directory-db', () => ({
    listGroupsFromDb: jest.fn().mockResolvedValue({
        groups: [
            { name: 'Learner', code: 'LEARNER', isActive: true },
            { name: 'ผู้สอน', code: 'INSTRUCTOR', isActive: true },
        ],
    }),
}));

import { decodeCsvFile, escapeCsvCell, parseCsvText, toCsv } from './csv';
import {
    getErrorCsv,
    MAX_DATA_ROWS,
    MAX_FILE_BYTES,
    previewImport,
    templateCsv,
} from './service';
import { clearImportStore, createImport, IMPORT_TTL_MS } from './store';
import prisma from '@/lib/prisma';

function csvFile(text, name = 'users.csv', type = 'text/csv') {
    const bytes = typeof text === 'string' ? new TextEncoder().encode(text) : text;
    return new File([bytes], name, { type });
}

beforeEach(() => {
    jest.clearAllMocks();
    clearImportStore();
    prisma.user.findMany.mockResolvedValue([]);
});

test('parses a quoted field', () => {
    expect(parseCsvText('username,full_name,email\nuser01,"สมชาย ใจดี",a@example.com')[1].values[1])
        .toBe('สมชาย ใจดี');
});

test('parses an embedded comma', () => {
    expect(parseCsvText('username,full_name,email\nuser01,"สมชาย, ใจดี",a@example.com')[1].values[1])
        .toBe('สมชาย, ใจดี');
});

test('parses an embedded newline', () => {
    expect(parseCsvText('username,full_name,email\nuser01,"บรรทัดหนึ่ง\nบรรทัดสอง",a@example.com')[1].values[1])
        .toBe('บรรทัดหนึ่ง\nบรรทัดสอง');
});

test('parses a doubled quote escape', () => {
    expect(parseCsvText('username,full_name,email\nuser01,"พูด ""สวัสดี""",a@example.com')[1].values[1])
        .toBe('พูด "สวัสดี"');
});

test('parses a BOM', () => {
    expect(parseCsvText('\uFEFFusername,full_name,email\nuser01,ชื่อ,a@example.com')[0].values[0])
        .toBe('username');
});

test('parses both CRLF and LF records', () => {
    const rows = parseCsvText('username,full_name,email\r\nuser01,ชื่อ,a@example.com\nuser02,ชื่อสอง,b@example.com');
    expect(rows).toHaveLength(3);
    expect(rows[2].values[0]).toBe('user02');
});

test('skips blank lines', () => {
    expect(parseCsvText('username,full_name,email\n\nuser01,ชื่อ,a@example.com\n\r\n')).toHaveLength(2);
});

test('keeps Thai text and emoji', () => {
    expect(parseCsvText('username,full_name,email\nuser01,"ผู้เรียน 😊",a@example.com')[1].values[1])
        .toBe('ผู้เรียน 😊');
});

test('returns an error for an unterminated quote', () => {
    expect(() => parseCsvText('username,full_name,email\nuser01,"ไม่ปิด,a@example.com'))
        .toThrow(expect.objectContaining({ code: 'INVALID_CSV' }));
});

test('parser handles the combined RFC 4180 fixture', () => {
    const rows = parseCsvText('\uFEFFusername,full_name,email\r\nu01,"ไทย, 😊\nบรรทัดสอง",a@example.com\nu02,"พูด ""สวัสดี""",b@example.com\r\n');
    expect(rows).toEqual([
        { line: 1, values: ['username', 'full_name', 'email'] },
        { line: 2, values: ['u01', 'ไทย, 😊\nบรรทัดสอง', 'a@example.com'] },
        { line: 4, values: ['u02', 'พูด "สวัสดี"', 'b@example.com'] },
    ]);
});

test('rejects invalid UTF-8 including Windows-874 bytes', async () => {
    await expect(decodeCsvFile(csvFile(Uint8Array.from([0x75, 0xFF, 0x0A]))))
        .rejects.toMatchObject({ code: 'INVALID_ENCODING' });
    await expect(decodeCsvFile(csvFile(Uint8Array.from([0x17, 0xD2, 0xB7, 0xB4, 0xCA, 0xCD, 0xBA, 0x0A]))))
        .rejects.toMatchObject({ code: 'INVALID_ENCODING' });
});

test('rejects a binary file containing NUL bytes', async () => {
    await expect(decodeCsvFile(csvFile(Uint8Array.from([0x75, 0x00, 0x0A]))))
        .rejects.toMatchObject({ code: 'INVALID_FILE' });
});

test('rejects a non-CSV extension', async () => {
    await expect(previewImport(csvFile('username,full_name,email\nuser01,ชื่อ,a@example.com', 'users.txt'), 7))
        .rejects.toMatchObject({ code: 'INVALID_FILE' });
});

test('rejects a non-CSV MIME type', async () => {
    await expect(previewImport(csvFile('username,full_name,email\nuser01,ชื่อ,a@example.com', 'users.csv', 'application/pdf'), 7))
        .rejects.toMatchObject({ code: 'INVALID_FILE' });
});

test('formula cells beginning with each dangerous prefix are warnings', async () => {
    const values = ['=bad', '+bad', '-bad', '@bad', '\tbad'];
    const result = await previewImport(
        csvFile(`username,full_name,email,role,group\nuser01,"${values.join(' ')}",a@example.com,ผู้เรียน,Learner\n`),
        7
    );
    expect(result.rows[0].status).toBe('WARNING');
    expect(result.rows[0].messages).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: 'FORMULA_INJECTION' }),
    ]));
});

test('formula cells are escaped in CSV output', async () => {
    const result = await previewImport(
        csvFile('username,full_name,email,role,group\nqa01,=ชื่อ,a@example.com,ผู้เรียน,Learner\n'),
        7
    );
    expect(result.rows[0].status).toBe('WARNING');
    expect(result.rows[0].messages).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: 'FORMULA_INJECTION' }),
    ]));
    expect(escapeCsvCell('=bad')).toBe("'=bad");
    const output = toCsv([['=bad', '+bad', '-bad', '@bad', '\tbad', '\rbad']]);
    expect(output).toContain("'=bad,'+bad,'-bad,'@bad,'\tbad");
    expect(output).toContain('"\'\rbad"');
});

test('missing required headers returns the missing header list', async () => {
    await expect(previewImport(csvFile('username,email\nu01,a@example.com\n'), 7))
        .rejects.toMatchObject({ code: 'MISSING_COLUMNS', details: { missing: ['full_name'] } });
});

test('QA round 2 F19: UTF-16 files (either byte order) are INVALID_ENCODING', async () => {
    const utf16le = Uint8Array.from([0xFF, 0xFE, ...Array.from('username\n', (c) => [c.charCodeAt(0), 0]).flat()]);
    const utf16be = Uint8Array.from([0xFE, 0xFF, ...Array.from('username\n', (c) => [0, c.charCodeAt(0)]).flat()]);
    await expect(decodeCsvFile(csvFile(utf16le))).rejects.toMatchObject({ code: 'INVALID_ENCODING' });
    await expect(decodeCsvFile(csvFile(utf16be))).rejects.toMatchObject({ code: 'INVALID_ENCODING' });
});

test('unknown columns produce a warning', async () => {
    const result = await previewImport(
        csvFile('USERNAME, full_name, EMAIL,extra\nu01,ผู้เรียน,a@example.com,ค่า\n'),
        7
    );
    // QA round 2 F19: a file-level warning; the row itself stays READY.
    expect(result.warnings).toEqual([expect.objectContaining({ code: 'UNKNOWN_COLUMN' })]);
    expect(result.rows[0].status).toBe('READY');
    expect(prisma.user.findMany).toHaveBeenCalled();
});

test('case and spacing in headers are tolerated', async () => {
    const result = await previewImport(
        csvFile(' USERNAME , Full_Name , EMAIL \nuser01,ชื่อ,a@example.com\n'),
        7
    );
    expect(result.rows[0].status).toBe('READY');
});

test('reports an invalid email', async () => {
    const result = await previewImport(
        csvFile('username,full_name,email\nuser01,ชื่อ,not-an-email\n'),
        7
    );
    expect(result.rows[0].status).toBe('ERROR');
    expect(result.rows[0].messages).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'INVALID_EMAIL' })]));
});

test('reports a username that is too short or has invalid characters', async () => {
    const result = await previewImport(
        csvFile('username,full_name,email\nx!,ชื่อ,a@example.com\n'),
        7
    );
    expect(result.rows[0].messages).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'INVALID_USERNAME' })]));
});

test('reports duplicate username in the file', async () => {
    const result = await previewImport(
        csvFile('username,full_name,email\nuser01,หนึ่ง,a@example.com\nuser01,สอง,b@example.com\n'),
        7
    );
    expect(result.rows[1].messages).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: 'DUPLICATE_USERNAME_IN_FILE' }),
    ]));
});

test('reports duplicate email in the file', async () => {
    const result = await previewImport(
        csvFile('username,full_name,email\nuser01,หนึ่ง,a@example.com\nuser02,สอง,a@example.com\n'),
        7
    );
    expect(result.rows[1].messages).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: 'DUPLICATE_EMAIL_IN_FILE' }),
    ]));
});

test('reports a duplicate against the database', async () => {
    prisma.user.findMany.mockResolvedValueOnce([{
        username: 'taken01',
        email: 'taken@example.com',
        deletedAt: null,
        status: 'active',
    }]);
    const result = await previewImport(csvFile('username,full_name,email\ntaken01,ชื่อ,other@example.com\n'), 7);
    expect(result.rows[0].messages).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: 'DUPLICATE_USERNAME' }),
    ]));
});

test('reports a duplicate against a trashed user and mentions the trash', async () => {
    prisma.user.findMany.mockResolvedValueOnce([{
        username: 'trash01',
        email: 'trash@example.com',
        deletedAt: new Date(),
        status: 'inactive',
    }]);
    const result = await previewImport(csvFile('username,full_name,email\ntrash01,ชื่อ,other@example.com\n'), 7);
    expect(result.rows[0].messages).toEqual(expect.arrayContaining([
        expect.objectContaining({ code: 'EXISTING_TRASHED_USER', message: expect.stringContaining('ถังขยะ') }),
    ]));
});

test('reports a bad role', async () => {
    const result = await previewImport(csvFile('username,full_name,email,role\nuser01,ชื่อ,a@example.com,manager\n'), 7);
    expect(result.rows[0].messages).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'INVALID_ROLE' })]));
});

test('maps each Thai role alias correctly', async () => {
    const result = await previewImport(csvFile(
        'username,full_name,email,role\nuser01,หนึ่ง,a@example.com,ผู้เรียน\nuser02,สอง,b@example.com,ผู้สอน\nuser03,สาม,c@example.com,ผู้ดูแล\n',
    ), 7);
    expect(result.rows.map((row) => row.role)).toEqual(['learner', 'instructor', 'admin']);
});

test('defaults an empty role to learner', async () => {
    const result = await previewImport(csvFile('username,full_name,email,role\nuser01,ชื่อ,a@example.com,\n'), 7);
    expect(result.rows[0].role).toBe('learner');
});

test('reports an unknown group', async () => {
    const result = await previewImport(csvFile('username,full_name,email,group\nuser01,ชื่อ,a@example.com,ไม่มี\n'), 7);
    expect(result.rows[0].messages).toEqual(expect.arrayContaining([expect.objectContaining({ code: 'UNKNOWN_GROUP' })]));
});

test('rejects a file over 2 MB', async () => {
    const oversized = {
        name: 'users.csv',
        type: 'text/csv',
        size: MAX_FILE_BYTES + 1,
        arrayBuffer: async () => new ArrayBuffer(0),
    };
    await expect(previewImport(oversized, 7)).rejects.toMatchObject({ code: 'FILE_TOO_LARGE', status: 413 });
});

test('rejects 2,001 data rows', async () => {
    const lines = ['username,full_name,email'];
    for (let index = 0; index < MAX_DATA_ROWS + 1; index += 1) {
        lines.push(`user${String(index).padStart(4, '0')},ชื่อ ${index},user${index}@example.com`);
    }
    await expect(previewImport(csvFile(lines.join('\n')), 7))
        .rejects.toMatchObject({ code: 'TOO_MANY_ROWS' });
});

test('error CSV prefixes formula cells and includes a reason column', () => {
    const importId = createImport({
        adminId: 7,
        fileName: 'errors.csv',
        rows: [{
            line: 2,
            username: '=bad',
            fullName: 'ชื่อ',
            email: 'a@example.com',
            role: 'learner',
            group: '',
            status: 'ERROR',
            messages: [{ code: 'INVALID_EMAIL', message: '+reason' }],
        }],
        totals: { rows: 1, valid: 0, errors: 1, warnings: 0 },
    });
    const output = getErrorCsv(importId, 7);
    expect(output).toContain("'=bad");
    expect(output).toContain('reason');
    expect(output).toContain("'+reason");
});

test('template is UTF-8 BOM CSV and formula-safe', () => {
    const output = templateCsv();
    expect(output.charCodeAt(0)).toBe(0xFEFF);
    expect(output).toContain('username,full_name,email,role,group');
    expect(output).not.toMatch(/(?:^|,)[=+@-]/m);
});

test('import IDs expire after the TTL', () => {
    const now = Date.now();
    jest.spyOn(Date, 'now').mockReturnValue(now);
    const importId = createImport({ adminId: 7, fileName: 'x.csv', rows: [], totals: {} });
    jest.spyOn(Date, 'now').mockReturnValue(now + IMPORT_TTL_MS + 1);
    expect(() => getErrorCsv(importId, 7)).toThrow(expect.objectContaining({ code: 'IMPORT_NOT_FOUND' }));
    Date.now.mockRestore();
});

test('the store evicts its oldest entry at the cap', () => {
    const ids = [];
    for (let index = 0; index < 21; index += 1) {
        ids.push(createImport({ adminId: 7, fileName: `${index}.csv`, rows: [], totals: {} }));
    }
    expect(() => getErrorCsv(ids[0], 7)).toThrow(expect.objectContaining({ code: 'IMPORT_NOT_FOUND' }));
    expect(getErrorCsv(ids[20], 7)).toContain('reason');
});
