import { notFound } from 'next/navigation';
import BookReader from '@/components/books/BookReader';
import { b } from '@/components/books/strings';
import { requireLearner } from '@/components/learner-home/session';

// L8 อ่านหนังสือ (Figma 353:34676 …). Full-screen reader; the API decides
// whether this learner may read the book (403/404 show the L8.7 state).
export const metadata = { title: b.metaShelf, robots: { index: false } };

export default async function BookReaderPage({ params, searchParams }) {
    const { id } = await params;
    if (!/^\d{1,12}$/.test(String(id))) notFound();
    const raw = Number((await searchParams)?.page);
    await requireLearner(`/books/${id}`);
    return <BookReader bookId={Number(id)} initialPage={Number.isInteger(raw) && raw > 0 ? raw : null} />;
}
