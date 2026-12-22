let warnedMissingContentOrigin = false;

export function isTinCanEnabled() {
  const value = String(process.env.TINCAN_ENABLED || "")
    .trim()
    .toLowerCase();
  const requested = ["1", "true", "yes", "on"].includes(value);
  const contentOrigin = String(process.env.TINCAN_CONTENT_ORIGIN || "").trim();
  if (
    requested &&
    !contentOrigin &&
    typeof window === "undefined" &&
    !warnedMissingContentOrigin
  ) {
    warnedMissingContentOrigin = true;
    console.warn(
      "[tincan] TINCAN_ENABLED is ignored until TINCAN_CONTENT_ORIGIN is configured.",
    );
  }
  return requested && Boolean(contentOrigin);
}
