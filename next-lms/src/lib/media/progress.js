export const MAX_PROGRESS_POSITION = 2_147_483_647;

export function clampProgressPosition({
  seekPolicy = "FREE",
  previousMax = 0,
  position = 0,
  watchedDelta = 0,
  durationSec = 0,
}) {
  const maxPosition = durationSec > 0
    ? Math.min(durationSec, MAX_PROGRESS_POSITION)
    : MAX_PROGRESS_POSITION;
  const safePrevious = Math.min(maxPosition, Math.max(0, Number(previousMax) || 0));
  const requested = Math.min(maxPosition, Math.max(0, Number(position) || 0));
  if (seekPolicy !== "NO_SKIP_UNWATCHED")
    return Math.max(safePrevious, requested);
  return Math.max(
    safePrevious,
    Math.min(
      requested,
      safePrevious + Math.max(0, Number(watchedDelta) || 0) + 5,
    ),
  );
}

export function isItemCompleted({ maxPositionSec = 0, durationSec = 0 }) {
  const duration = Number(durationSec);
  return (
    Number.isFinite(duration) &&
    duration > 0 &&
    Number(maxPositionSec) >= duration * 0.95
  );
}

export function isCourseCompleted({
  items = [],
  progress = [],
  completionMode = "ALL_ITEMS",
  completionPercent = null,
}) {
  if (items.length === 0) return false;
  const completed = new Set(
    progress
      .filter((row) => row.completed)
      .map((row) => String(row.mediaItemId)),
  );
  const percentage =
    (items.filter((item) => completed.has(String(item.mediaItemId || item.id)))
      .length /
      items.length) *
    100;
  return completionMode === "PERCENT"
    ? percentage >= Number(completionPercent)
    : percentage === 100;
}

// --- Watch-time anti-fraud (beacons are client-reported) -------------------
// Credited watch time per beacon is bounded by the server clock since the
// previous beacon for this learner + clip (MediaProgress.updatedAt, second
// precision, hence the tolerance), by the clip length, and for a first beacon
// by FIRST_BEACON_CREDIT_SEC (the player saves every 15 s).
export const BEACON_TOLERANCE_SEC = 3;
export const FIRST_BEACON_CREDIT_SEC = 20;
// A clip only completes after real accumulated watch time of at least this
// share of its length (seeking to the end is not enough).
export const COMPLETION_WATCH_RATIO = 0.8;

export function creditedWatchSeconds({ watchedDelta = 0, previousAt = null, now = new Date(), durationSec = 0 }) {
  const claimed = Math.max(0, Number(watchedDelta) || 0);
  let allowance = FIRST_BEACON_CREDIT_SEC;
  if (previousAt) {
    const elapsed = (now.getTime() - new Date(previousAt).getTime()) / 1000;
    allowance = Math.max(0, Number.isFinite(elapsed) ? elapsed : 0) + BEACON_TOLERANCE_SEC;
  }
  let credit = Math.min(claimed, allowance);
  const duration = Number(durationSec);
  if (Number.isFinite(duration) && duration > 0) credit = Math.min(credit, duration);
  return Math.round(credit * 100) / 100;
}

export function isItemWatched({ maxPositionSec = 0, watchedSeconds = 0, durationSec = 0 }) {
  const duration = Number(durationSec);
  return isItemCompleted({ maxPositionSec, durationSec: duration })
    && Number(watchedSeconds) >= duration * COMPLETION_WATCH_RATIO;
}

/**
 * The course section that stands for the media player in the learning_progress
 * store: the first active section that is not a quiz and not bound to a lesson
 * package or a book (those complete by their own rules). Sections must be in
 * course order. Returns null when there is none.
 */
export function mediaProjectionSection(sections = []) {
  return sections.find((section) =>
    String(section?.sectionType || "").toLowerCase() !== "quiz"
    && !section?.lessonPackageId
    && !section?.bookId) || null;
}
