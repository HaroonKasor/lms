// Lesson list states (Learner/PlaylistItem: Done / NotStarted / Locked, plus
// "current"). Locking is a display rule for no-skip courses: everything after
// the first unfinished clip waits until that clip is watched. The server
// decides completion; `completed` comes from its progress rows.

/**
 * @param {Array<{ key: number, completed: boolean }>} items
 * @returns {Array<{ status: 'done'|'notStarted'|'locked', current: boolean }>}
 */
export function lessonStates(items, currentKey, noSkip) {
    const list = Array.isArray(items) ? items : [];
    const firstOpen = list.findIndex((item) => !item.completed);
    return list.map((item, index) => {
        const current = item.key === currentKey;
        let status = item.completed ? 'done' : 'notStarted';
        if (!item.completed && !current && noSkip && firstOpen >= 0 && index > firstOpen) status = 'locked';
        return { status, current };
    });
}

/** Can the learner open item `index` right now? */
export function canOpen(states, index) {
    const state = states?.[index];
    return Boolean(state) && (state.current || state.status !== 'locked');
}

/** Done / total for the top bar ("7/12 คลิป" and the percent). */
export function courseCounts(items) {
    const list = Array.isArray(items) ? items : [];
    const done = list.filter((item) => item.completed).length;
    return { done, total: list.length, percent: list.length ? Math.round((done / list.length) * 100) : 0 };
}
