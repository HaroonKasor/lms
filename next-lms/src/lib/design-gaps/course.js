import { publicUserName } from "@/lib/server/public-user";

/** Normalizes short string-array fields persisted as JSON. */
export function normalizeStringArray(value, { maxItems, maxLength }) {
  if (!Array.isArray(value)) return [];
  return value
    .map((item) => String(item || "").trim())
    .filter(Boolean)
    .slice(0, maxItems)
    .map((item) => item.slice(0, maxLength));
}

/** Computes duration only when the course does not have an explicit estimate. */
export function resolveEstimatedMinutes(estimatedMinutes, lessons = []) {
  if (Number.isInteger(estimatedMinutes) && estimatedMinutes >= 0)
    return estimatedMinutes;
  return lessons.reduce(
    (total, lesson) =>
      total + Math.max(0, Number(lesson?.durationMinutes || 0)),
    0,
  );
}

/** Redacts instructor records for the public API. */
export function publicInstructor(user) {
  const profile = user?.profile || {};
  return {
    id: user?.id == null ? null : Number(user.id),
    name: publicUserName(user),
    avatar: profile.avatarUrl || null,
    bio: profile.bio || null,
    expertise: Array.isArray(profile.expertise) ? profile.expertise : [],
    headline: profile.headline || null,
  };
}
