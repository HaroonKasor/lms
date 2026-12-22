import { requireSession } from '@/lib/server/auth';
import prisma from '@/lib/prisma';
import { bookJsonError } from '@/lib/books/errors';
import { readableBook } from '@/lib/books/service';

export async function DELETE(request, { params }) { try { const { session, response } = await requireSession(request); if (response) return response; const { id, page } = await params; const book = await readableBook(Number(id), session); await prisma.bookBookmark.deleteMany({ where: { userId: session.uid, bookId: book.id, page: Number(page) } }); return new Response(null, { status: 204 }); } catch (error) { return bookJsonError(error); } }
