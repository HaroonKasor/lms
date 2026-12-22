import { adminRoute, json } from '@/lib/question-bank/http';
import { parseId } from '@/lib/question-bank/errors';
import { deleteCategory, updateCategory } from '@/lib/question-bank/service';

/** PATCH {name?, sortOrder?} */
export async function PATCH(request, { params }) {
    return adminRoute(request, async (ctx, body) => {
        const { bankId, categoryId } = await params;
        return json({ category: await updateCategory(ctx, parseId(bankId, 'bankId'), parseId(categoryId, 'categoryId'), body) });
    }, { write: true, body: true });
}

export async function DELETE(request, { params }) {
    return adminRoute(request, async (ctx) => {
        const { bankId, categoryId } = await params;
        return json(await deleteCategory(ctx, parseId(bankId, 'bankId'), parseId(categoryId, 'categoryId')));
    }, { write: true });
}
