import { BookOpen } from 'lucide-react';
import { cx } from '@/components/ui';
import { coverColour } from './model';

/**
 * Book cover (Figma L7.1 "Cover", 216×288, radius 6, Shadow/SM): the uploaded
 * cover image, or a coloured card with the title and a book-open icon.
 * Decorative: the card's text names the book.
 */
export default function BookCover({ book, size = 'lg', className }) {
    const small = size === 'sm';
    if (book?.coverUrl) {
        return (
            <span aria-hidden="true" className={cx('block overflow-hidden rounded-tag bg-muted shadow-elev-sm', small ? 'h-[86px] w-16' : 'aspect-[3/4] w-full', className)}>
                <img src={book.coverUrl} alt="" className="size-full object-cover" loading="lazy" decoding="async" />
            </span>
        );
    }
    return (
        <span
            aria-hidden="true"
            style={{ backgroundColor: coverColour(book?.id) }}
            className={cx('flex flex-col justify-between rounded-tag text-on-brand shadow-elev-sm', small ? 'h-[86px] w-16 items-center justify-center p-0' : 'aspect-[3/4] w-full p-5', className)}
        >
            {small ? null : <span className="line-clamp-4 text-h4 font-semibold">{book?.title}</span>}
            <BookOpen size={small ? 24 : 28} />
        </span>
    );
}
