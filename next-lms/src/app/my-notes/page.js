import CatalogShell from '@/components/catalog/CatalogShell';
import { requireLearner } from '@/components/catalog/shellUser';
import NotesView from '@/components/notes/NotesView';
import { mediaCourseIdsFor } from '@/components/notes/notesData';
import { t } from '@/components/notes/strings';

// L5.1 / L5.3 my notes (Figma 282:1094, 375:2060). Replaces the old mock page.
// Signed-in learners only; GET/PATCH/DELETE /api/notes.

export const metadata = { title: t.metaTitle, robots: { index: false, follow: false } };

export default async function MyNotesPage() {
    const user = await requireLearner('/my-notes');
    const mediaCourseIds = await mediaCourseIdsFor(user.id);
    return (
        <CatalogShell user={user} activeHref={null}>
            <NotesView mediaCourseIds={mediaCourseIds} />
        </CatalogShell>
    );
}
