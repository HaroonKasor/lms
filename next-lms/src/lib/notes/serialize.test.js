/** @jest-environment node */
import { NOTE_SELECT, serializeNote } from './service';

const base = { id: 41n, courseId: 12n, sectionId: 8n, positionSeconds: 94, body: 'x', createdAt: new Date('2026-11-13T10:15:00Z'), updatedAt: new Date('2026-11-13T10:20:00Z'), course: { title: 'C' }, section: { title: 'S' } };

test('notes carry mediaItemId (number or null) so the player can jump to the clip', () => {
    expect(serializeNote({ ...base, mediaItemId: 6n }).mediaItemId).toBe(6);
    expect(serializeNote({ ...base, mediaItemId: null }).mediaItemId).toBeNull();
    expect(NOTE_SELECT.mediaItemId).toBe(true);
});
