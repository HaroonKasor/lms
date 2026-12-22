// Server-only: the signed-in user for the public header's account menu.
// UX only, never an access check. Any failure renders the logged-out header.
// Sends only username + role to the client (no email, no ids).
import { cookies } from 'next/headers';
import { getCookieStoreSession } from '@/lib/server/auth';

export async function getHeaderUser() {
    try {
        const session = await getCookieStoreSession(await cookies());
        return session ? { username: session.user?.username || '', role: session.role } : null;
    } catch {
        return null;
    }
}
