// Scroll-spy for the legal TOC, as a pure function so it is unit-tested.

/**
 * The section the reader is in: the last one whose top has scrolled above
 * `offset` px (below the sticky header). Before the first section, the first
 * one; at the very bottom of the page, the last one (short final sections
 * can never reach the offset line otherwise).
 *
 * @param {{ id: string, top: number }[]} sections  tops relative to the viewport, in order
 * @param {number} offset
 * @param {boolean} [atBottom]
 */
export function activeSection(sections, offset, atBottom = false) {
    if (!sections.length) return null;
    if (atBottom) return sections[sections.length - 1].id;
    let current = sections[0].id;
    for (const section of sections) {
        if (section.top - offset <= 1) current = section.id;
        else break;
    }
    return current;
}
