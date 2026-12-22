// Bank import (dry-run or all-or-nothing commit) and export.
import prisma from '@/lib/prisma';
import { decodeCsvFile } from '@/lib/user-import/csv';
import { qbError } from './errors';
import { analyseImport, MAX_IMPORT_BYTES, questionsToCsv } from './csv';
import { audit, findBank } from './service';
import { dbJson } from './db-json';

async function readCsvFile(file) {
    if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') throw qbError('INVALID_FILE', 'ต้องแนบไฟล์ CSV', 'file');
    if (!/\.csv$/i.test(String(file.name || ''))) throw qbError('INVALID_FILE', 'รองรับเฉพาะไฟล์ .csv', 'file');
    if (Number(file.size) > MAX_IMPORT_BYTES) throw qbError('FILE_TOO_LARGE', 'ไฟล์ต้องไม่เกิน 1 MB', 'file');
    try {
        const { text } = await decodeCsvFile(file);
        return text;
    } catch (error) {
        if (error?.code === 'INVALID_ENCODING') throw qbError('INVALID_ENCODING', 'บันทึกไฟล์เป็น CSV UTF-8 แล้วลองใหม่', 'file');
        throw qbError('INVALID_FILE', 'อ่านไฟล์ไม่ได้', 'file');
    }
}

function publicReport(report) {
    return {
        totals: report.totals,
        newCategories: report.newCategories,
        rows: report.rows.map(({ data, ...row }) => row),
    };
}

/** dryRun → report only. Otherwise every row is written in one transaction, or nothing (422). */
export async function importQuestions(ctx, bankId, file, { dryRun }) {
    await findBank(ctx, bankId);
    const text = await readCsvFile(file);
    const categories = await prisma.questionBankCategory.findMany({ where: { bankId }, select: { id: true, name: true } });
    const report = analyseImport(text, categories.map((category) => category.name));
    if (dryRun) return { dryRun: true, ...publicReport(report) };
    if (report.totals.errors > 0) {
        const error = qbError('IMPORT_HAS_ERRORS', `พบข้อผิดพลาด ${report.totals.errors} แถว ยังไม่ได้นำเข้าข้อใดเลย`, 'file');
        error.body = { dryRun: false, ...publicReport(report) };
        throw error;
    }
    const imported = await prisma.$transaction(async (tx) => {
        const idByName = new Map(categories.map((category) => [category.name.trim(), category.id]));
        for (const name of report.newCategories) {
            const created = await tx.questionBankCategory.create({ data: { bankId, name }, select: { id: true } });
            idByName.set(name, created.id);
        }
        await tx.bankQuestion.createMany({
            data: report.rows.map((row) => ({
                ...row.data,
                options: dbJson(row.data.options),
                bankId,
                categoryId: idByName.get(row.category),
                createdById: ctx.session.uid,
                updatedById: ctx.session.uid,
            })),
        });
        return report.rows.length;
    }, { timeout: 30_000 });
    await audit(ctx, 'IMPORT', 'BANK_QUESTION', bankId, `Imported ${imported} bank questions`, { bankId, rows: imported, newCategories: report.newCategories.length });
    return { dryRun: false, imported, newCategories: report.newCategories };
}

export async function exportQuestions(ctx, bankId) {
    const bank = await findBank(ctx, bankId);
    const questions = await prisma.bankQuestion.findMany({
        where: { bankId, status: 'active' },
        select: { type: true, difficulty: true, stem: true, options: true, answerKey: true, explanation: true, points: true, tags: true, exclusionGroup: true, category: { select: { name: true } } },
        orderBy: [{ categoryId: 'asc' }, { id: 'asc' }],
        take: 10_000,
    });
    await audit(ctx, 'EXPORT', 'QUESTION_BANK', bankId, `Exported ${questions.length} bank questions`);
    return { bank, csv: questionsToCsv(questions.map((question) => ({ ...question, categoryName: question.category.name }))) };
}
