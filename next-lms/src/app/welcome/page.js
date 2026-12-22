import { cookies } from 'next/headers';
import prisma from '@/lib/prisma';
import { getCookieStoreSession } from '@/lib/server/auth';
import { WelcomeView } from '@/components/auth/VerifyViews';
import { s } from '@/components/auth/strings';

// B7.6 welcome, where to start (Figma 460:14173). Public; greets by first
// name only when a session exists.
export const metadata = {
    title: `${s.welcomeTitle('')} · GoSkillUp`,
    robots: { index: false, follow: false },
};

async function firstName() {
    try {
        const session = await getCookieStoreSession(await cookies());
        if (!session?.uid) return '';
        const user = await prisma.user.findUnique({ where: { id: session.uid }, select: { profile: { select: { firstName: true } } } });
        return String(user?.profile?.firstName || '').slice(0, 60);
    } catch {
        return '';
    }
}

export default async function WelcomePage() {
    return <WelcomeView firstName={await firstName()} />;
}
