import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/server/auth';
import { listGroupsFromDb } from '@/lib/server/group-directory-db';

// Admins and instructors need only stable IDs and display names for round restrictions.
export async function GET(request) {
    const { response } = await requireSession(request, { requireAdmin: true, allowInstructor: true });
    if (response) return response;
    const { groups } = await listGroupsFromDb();
    return NextResponse.json({ items: groups.filter((group) => group.isActive).map((group) => ({ id: group.id, name: group.name })) });
}
