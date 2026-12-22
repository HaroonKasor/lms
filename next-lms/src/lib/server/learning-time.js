// Daily learning minutes (dashboard chart), Asia/Bangkok calendar days.
//
// Source: media playback credited by POST /api/media/progress into
// learning_time_daily. Why a new table: no existing store has per-day time.
// media_progress keeps one cumulative watched_seconds per clip with only a
// last-updated time, learning_progress has no timestamps at all, and xAPI
// durations only exist for TinCan packages (parked).
//
// Accuracy, honestly: this counts playback time the player reports for media
// courses only (section/YouTube-lesson courses, quizzes and reading are not
// counted). The server cannot see a screen, so a client could report playback
// it did not do; what it cannot do is report more than real elapsed time:
// each credit is capped by the wall-clock seconds since the previous credit
// for that learner that day (so parallel tabs do not add up) and by
// MAX_CREDIT_PER_REQUEST_SEC; the first credit of a day is capped at
// FIRST_CREDIT_SEC.

export const FIRST_CREDIT_SEC = 60;
export const MAX_CREDIT_PER_REQUEST_SEC = 300;
export const MAX_DAYS = 31;
const BANGKOK_OFFSET_MS = 7 * 60 * 60 * 1000; // UTC+7, no daylight saving

/** 'YYYY-MM-DD' of `date` in Asia/Bangkok. */
export function bangkokDay(date = new Date()) {
    return new Date(new Date(date).getTime() + BANGKOK_OFFSET_MS).toISOString().slice(0, 10);
}

/**
 * Credit reported playback to today's row in one atomic statement. MySQL
 * evaluates ON DUPLICATE KEY UPDATE assignments left to right, so `seconds`
 * reads the previous `last_credit_at` before it is moved to NOW().
 */
export async function creditLearningTime(db, { userId, watchedDelta, now = new Date() }) {
    const delta = Math.floor(Math.min(Math.max(Number(watchedDelta) || 0, 0), MAX_CREDIT_PER_REQUEST_SEC));
    if (!userId || delta <= 0) return 0;
    const day = bangkokDay(now);
    await db.$executeRaw`
        INSERT INTO learning_time_daily (user_id, day, seconds, last_credit_at)
        VALUES (${userId}, ${day}, ${Math.min(delta, FIRST_CREDIT_SEC)}, NOW())
        ON DUPLICATE KEY UPDATE
            seconds = seconds + LEAST(${delta}, GREATEST(0, TIMESTAMPDIFF(SECOND, last_credit_at, NOW()))),
            last_credit_at = NOW()`;
    return delta;
}

/** The last `days` Bangkok days (oldest first), zero-filled. */
export async function readLearningTime(db, { userId, days = 7, now = new Date() }) {
    const count = Math.min(Math.max(Math.floor(days), 1), MAX_DAYS);
    const today = bangkokDay(now);
    const keys = [];
    for (let i = count - 1; i >= 0; i -= 1) {
        keys.push(new Date(Date.parse(`${today}T00:00:00Z`) - i * 86400000).toISOString().slice(0, 10));
    }
    const rows = await db.learningTimeDaily.findMany({
        where: { userId, day: { gte: new Date(`${keys[0]}T00:00:00Z`), lte: new Date(`${today}T00:00:00Z`) } },
        select: { day: true, seconds: true },
    });
    const byDay = new Map(rows.map((row) => [new Date(row.day).toISOString().slice(0, 10), Number(row.seconds) || 0]));
    const list = keys.map((date) => {
        const seconds = byDay.get(date) || 0;
        return { date, seconds, minutes: Math.round(seconds / 60) };
    });
    const totalSeconds = list.reduce((sum, item) => sum + item.seconds, 0);
    return { timezone: 'Asia/Bangkok', source: 'media_playback', days: list, totalSeconds, totalMinutes: Math.round(totalSeconds / 60) };
}
