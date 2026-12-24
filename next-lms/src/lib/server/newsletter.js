import prisma from '@/lib/prisma';

export async function subscribeNewsletter({
    email,
    source = 'footer',
    requestedIp = null,
    userAgent = null,
} = {}) {
    const safeEmail = String(email || '').trim().toLowerCase();
    if (!safeEmail) {
        throw new Error('Missing email');
    }

    const data = {
        status: 'active',
        source: String(source || '').slice(0, 64) || null,
        requestedIp: String(requestedIp || '').slice(0, 64) || null,
        userAgent: String(userAgent || '').slice(0, 255) || null,
    };
    try {
        await prisma.newsletterSubscriber.create({
            data: { ...data, email: safeEmail },
            select: { id: true },
        });
        return { state: 'subscribed' };
    } catch (error) {
        // The email is unique, so a first subscription has exactly one winner.
        if (error?.code !== 'P2002') throw error;
    }

    const { count } = await prisma.newsletterSubscriber.updateMany({
        where: { email: safeEmail, status: { not: 'active' } },
        data: { ...data, subscribedAt: new Date(), unsubscribedAt: null },
    });
    return { state: count === 1 ? 'reactivated' : 'already_subscribed' };
}
