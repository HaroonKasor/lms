// Order of the lesson panel rows (Figma L9.1 / L9.3), pure and unit-tested.
//
// The clips of a media course are one course section (the "projection"
// section: the first active section that is not a quiz, a lesson package or a
// book). Packages and books bound to other sections carry that section's
// `order`, so they sit before or after the whole block of clips by section
// order. Books bound to the course itself (order null) stay under
// "หนังสือประกอบ".
//
// The companions API does not send the clips' own section order yet (backend
// gap). Until it does (`clipsOrder`), the clips take the lowest positive order
// no companion uses: sections are created in sequence, so with companions at
// 2 and 3 the clips are section 1, and with a package at 1 they follow it.

export function clipsAnchor(orders, clipsOrder = null) {
    if (Number.isSafeInteger(clipsOrder)) return clipsOrder;
    const used = new Set(orders.filter((n) => Number.isSafeInteger(n)));
    let n = 1;
    while (used.has(n)) n += 1;
    return n;
}

/**
 * → { rows: [{ kind: 'clip', index } | { kind: 'package', item } | { kind: 'book', item }], courseBooks }
 */
export function lessonRows(clipCount, companions) {
    const packages = Array.isArray(companions?.packages) ? companions.packages : [];
    const books = Array.isArray(companions?.books) ? companions.books : [];
    const placed = [
        ...packages.map((item) => ({ kind: 'package', item })),
        ...books.filter((item) => Number.isSafeInteger(item.order)).map((item) => ({ kind: 'book', item })),
    ];
    const rank = (row) => (Number.isSafeInteger(row.item.order) ? row.item.order : Number.MAX_SAFE_INTEGER);
    placed.sort((a, b) => rank(a) - rank(b) || (a.kind === b.kind ? 0 : a.kind === 'package' ? -1 : 1) || a.item.id - b.item.id);
    const anchor = clipsAnchor(placed.map((row) => row.item.order), companions?.clipsOrder ?? null);
    const clips = Array.from({ length: Math.max(0, clipCount) }, (_, index) => ({ kind: 'clip', index }));
    return {
        rows: [...placed.filter((row) => rank(row) < anchor), ...clips, ...placed.filter((row) => rank(row) >= anchor)],
        courseBooks: books.filter((item) => !Number.isSafeInteger(item.order)),
    };
}
