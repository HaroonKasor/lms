'use client';

import { useEffect, useMemo, useState } from 'react';
import { usePathname } from 'next/navigation';
import { MessageCircle, X } from 'lucide-react';
import ChatPanel from '@/components/ui/ChatPanel';
import { buildChatTeaserRouteKey, resolveChatTeaserMessage } from '@/lib/chat-teaser';

const CHAT_OPEN_STORAGE_KEY = 'lms_ui_chat_open';
const CHAT_TEASER_LAST_SHOWN_KEY = 'lms_ui_chat_teaser_last_shown_v1';
const CHAT_TEASER_DISMISSED_PREFIX = 'lms_ui_chat_teaser_dismissed_v1';
const CHAT_TEASER_COOLDOWN_MS = 45 * 60 * 1000;
const CHAT_TEASER_AUTO_HIDE_MS = 7000;

// Thai copy for the teaser lines that lib/chat-teaser.js still returns in English
// (ui-design-rules §7: translate on the front end). Unknown lines pass through.
const TEASER_TH = {
    'Want a quick summary of your learning progress?': 'อยากดูสรุปความคืบหน้าการเรียนไหม',
    'Need a hint for this lesson?': 'อยากได้คำใบ้สำหรับบทเรียนนี้ไหม',
    'Need help choosing what to learn next?': 'ให้ช่วยเลือกคอร์สที่จะเรียนต่อไหม',
    'Need help choosing the right course?': 'ให้ช่วยเลือกคอร์สที่เหมาะกับคุณไหม',
    'Need help comparing SkillUp features?': 'ให้ช่วยเปรียบเทียบความสามารถของ SkillUp ไหม',
    'Ask me about the SkillUp project and team.': 'ถามเรื่องโครงการและทีม SkillUp ได้เลย',
    'Need contact information quickly?': 'อยากได้ช่องทางติดต่อไหม',
    'Anything you want help with right now?': 'มีอะไรให้ช่วยตอนนี้ไหม',
    'Have questions? Ask SkillBot anytime.': 'มีคำถามไหม ถามผู้ช่วยการเรียนได้ทุกเมื่อ',
};

/**
 * Floating learning assistant. `launcher="fab"` draws the redesign's
 * Learner/ChatFab (Figma 183:536): a 56px blue circle with a message icon,
 * 32px from the bottom-right, X while open, no teaser or float animation.
 * The default launcher is the legacy one, kept for pages not redesigned yet.
 */
export default function HomeFloatingChatbot({ launcher = 'legacy' }) {
    const pathname = usePathname();
    const [open, setOpen] = useState(false);
    const [ready, setReady] = useState(false);
    const [collapsed, setCollapsed] = useState(false);
    const [showTeaser, setShowTeaser] = useState(false);
    const teaserMessage = useMemo(() => resolveChatTeaserMessage(pathname, false), [pathname]);
    const teaserRouteKey = useMemo(() => buildChatTeaserRouteKey(pathname), [pathname]);

    useEffect(() => {
        try {
            setOpen(localStorage.getItem(CHAT_OPEN_STORAGE_KEY) === '1');
        } catch {
            setOpen(false);
        } finally {
            setReady(true);
        }
    }, []);

    useEffect(() => {
        if (!ready) return;
        try {
            if (open) {
                localStorage.setItem(CHAT_OPEN_STORAGE_KEY, '1');
            } else {
                localStorage.removeItem(CHAT_OPEN_STORAGE_KEY);
            }
        } catch {
            // ignore storage errors
        }
    }, [open, ready]);

    // Additive (phase 1f): help-centre "ถามผู้ช่วยการเรียน" buttons open the panel.
    useEffect(() => {
        const openChat = () => setOpen(true);
        window.addEventListener('gsu:open-chat', openChat);
        return () => window.removeEventListener('gsu:open-chat', openChat);
    }, []);

    useEffect(() => {
        const onScroll = () => {
            setCollapsed(window.scrollY > 140);
        };
        onScroll();
        window.addEventListener('scroll', onScroll, { passive: true });
        return () => window.removeEventListener('scroll', onScroll);
    }, []);

    useEffect(() => {
        if (!ready || open || collapsed || !teaserMessage) {
            setShowTeaser(false);
            return undefined;
        }

        let revealTimer = null;
        try {
            const now = Date.now();
            const lastShownAt = Number(localStorage.getItem(CHAT_TEASER_LAST_SHOWN_KEY) || 0);
            const dismissKey = `${CHAT_TEASER_DISMISSED_PREFIX}:guest:${teaserRouteKey}`;
            const dismissed = localStorage.getItem(dismissKey) === '1';
            if (dismissed || now - lastShownAt < CHAT_TEASER_COOLDOWN_MS) {
                setShowTeaser(false);
                return undefined;
            }

            revealTimer = setTimeout(() => {
                setShowTeaser(true);
                try {
                    localStorage.setItem(CHAT_TEASER_LAST_SHOWN_KEY, String(Date.now()));
                } catch {
                    // ignore storage write errors
                }
            }, 900);
        } catch {
            setShowTeaser(false);
        }

        return () => {
            if (revealTimer) clearTimeout(revealTimer);
        };
    }, [ready, open, collapsed, teaserMessage, teaserRouteKey]);

    useEffect(() => {
        if (!showTeaser) return undefined;
        const timer = setTimeout(() => setShowTeaser(false), CHAT_TEASER_AUTO_HIDE_MS);
        return () => clearTimeout(timer);
    }, [showTeaser]);

    const dismissTeaser = (persistDismiss = true) => {
        setShowTeaser(false);
        if (!persistDismiss) return;
        try {
            localStorage.setItem(`${CHAT_TEASER_DISMISSED_PREFIX}:guest:${teaserRouteKey}`, '1');
        } catch {
            // ignore storage write errors
        }
    };

    if (launcher === 'fab') {
        return (
            <>
                <div className="lift-over-cookie-bar fixed bottom-8 right-8 z-[88] max-sm:bottom-4 max-sm:right-4">
                    <button
                        type="button"
                        onClick={() => setOpen((prev) => !prev)}
                        aria-label={open ? 'ปิดผู้ช่วยการเรียน' : 'ผู้ช่วยการเรียน'}
                        aria-expanded={open}
                        className="flex size-14 cursor-pointer items-center justify-center rounded-pill bg-brand text-on-brand shadow-elev-lg transition-colors duration-150 ui-hover:bg-brand-strong outline-none ui-focus-visible:outline-solid ui-focus-visible:outline-2 ui-focus-visible:outline-offset-2 ui-focus-visible:outline-focus motion-reduce:transition-none"
                    >
                        {open ? <X aria-hidden="true" size={24} /> : <MessageCircle aria-hidden="true" size={24} />}
                    </button>
                </div>
                <ChatPanel isOpen={open} onClose={() => setOpen(false)} variant="compact" showQuickActions={false} />
            </>
        );
    }

    return (
        <>
            <style>{`
                @keyframes homeChatFloat {
                    0% { transform: translateY(0px); }
                    50% { transform: translateY(-8px); }
                    100% { transform: translateY(0px); }
                }
                @keyframes homeChatPulse {
                    0% { transform: scale(1); opacity: 0.45; }
                    70% { transform: scale(1.25); opacity: 0; }
                    100% { transform: scale(1.25); opacity: 0; }
                }
            `}</style>

            <div className={`lift-over-cookie-bar fixed right-4 z-[88] transition-all duration-300 sm:right-6 ${collapsed ? 'bottom-3 sm:bottom-4' : 'bottom-5 sm:bottom-6'}`}>
                {showTeaser ? (
                    <div className="absolute bottom-[calc(100%+10px)] right-0 w-[240px] max-w-[82vw] rounded-xl border border-[#D9E3FF] bg-white px-3 py-2.5 shadow-[0_14px_34px_rgba(8,20,55,0.14)]">
                        <button
                            type="button"
                            onClick={() => dismissTeaser(true)}
                            className="absolute right-2 top-1.5 text-[16px] leading-none text-[#92A1BC] hover:text-[#5D6B86]"
                            aria-label="ปิดคำแนะนำ"
                        >
                            ×
                        </button>
                        <button
                            type="button"
                            onClick={() => {
                                dismissTeaser(true);
                                setOpen(true);
                            }}
                            className="block w-full pr-5 text-left text-[12px] leading-5 text-[#243B66]"
                        >
                            {TEASER_TH[teaserMessage] || teaserMessage}
                        </button>
                        <span
                            aria-hidden="true"
                            className="absolute -bottom-1.5 right-6 h-3 w-3 rotate-45 border-b border-r border-[#D9E3FF] bg-white"
                        />
                    </div>
                ) : null}
                <button
                    type="button"
                    onClick={() => {
                        dismissTeaser(false);
                        setOpen((prev) => !prev);
                    }}
                    title="เปิดผู้ช่วยการเรียน"
                    aria-label="เปิดผู้ช่วยการเรียน"
                    className={`group relative flex items-center justify-center transition-transform duration-300 hover:scale-105 focus:outline-none ${collapsed ? 'h-[42px] w-[42px]' : 'h-[62px] w-[62px]'}`}
                    style={{ animation: collapsed ? 'none' : 'homeChatFloat 3.2s ease-in-out infinite' }}
                >
                    {!open ? (
                        <span
                            aria-hidden="true"
                            className={`pointer-events-none absolute inset-0 rounded-full border border-[#A8B7FF]/50 ${collapsed ? 'hidden' : ''}`}
                            style={{ animation: 'homeChatPulse 2.4s ease-out infinite' }}
                        />
                    ) : null}
                    <img
                        src="/chatbothome.png"
                        alt=""
                        className={`object-contain drop-shadow-[0_8px_20px_rgba(8,20,55,0.32)] transition-all duration-300 ${collapsed ? 'h-[42px] w-[42px]' : 'h-[62px] w-[62px]'}`}
                    />
                </button>
            </div>

            <ChatPanel
                isOpen={open}
                onClose={() => setOpen(false)}
                variant="compact"
                showQuickActions={false}
            />
        </>
    );
}
