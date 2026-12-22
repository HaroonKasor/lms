import Link from 'next/link';
import { MessageCircle } from 'lucide-react';
import { cx, focusRing } from '@/components/ui/cx';
import { s } from './strings';

/**
 * B4.4 entry point only: the floating "ผู้ช่วยการเรียน" button, bottom right,
 * shown to learners who can open the lessons. The assistant panel itself
 * lives in the player (phase 3b).
 */
export default function AssistantButton({ href }) {
    return (
        <div className="lift-over-cookie-bar fixed bottom-6 right-6 z-30 max-sm:bottom-4 max-sm:right-4">
            <Link
                href={href}
                aria-label={s.assistant}
                className={cx('inline-flex size-14 items-center justify-center rounded-pill bg-brand text-on-brand shadow-elev-lg ui-hover:bg-brand-strong', focusRing)}
            >
                <MessageCircle aria-hidden="true" size={24} />
            </Link>
        </div>
    );
}
