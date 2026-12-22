'use client';

import { MessageCircle } from 'lucide-react';
import { buttonClasses, cx } from '@/components/ui';
import { helpStrings as s } from './strings';

/** Event the floating learning assistant (HomeFloatingChatbot) listens to. */
export const OPEN_CHAT_EVENT = 'gsu:open-chat';

/** "ถามผู้ช่วยการเรียน": opens the floating assistant on this page. */
export default function AskAssistantButton({ block = false }) {
    return (
        <button
            type="button"
            onClick={() => window.dispatchEvent(new CustomEvent(OPEN_CHAT_EVENT))}
            className={cx(buttonClasses({ variant: 'primary', size: 'lg', pill: true, block }))}
        >
            <MessageCircle aria-hidden="true" size={18} />
            {s.askAssistant}
        </button>
    );
}
