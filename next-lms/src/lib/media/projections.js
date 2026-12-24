// Media API display fields. Storage paths and owning user IDs are private.
export const MEDIA_ITEM_SELECT = {
  id: true,
  categoryId: true,
  title: true,
  description: true,
  type: true,
  youtubeId: true,
  durationSec: true,
  thumbnailPath: true,
  tags: true,
  active: true,
  availableFrom: true,
  availableUntil: true,
  sizeBytes: true,
  createdAt: true,
  updatedAt: true,
};

export function toMediaItem(item) {
  return Object.fromEntries(Object.keys(MEDIA_ITEM_SELECT).map((key) => [key, item[key]]));
}

export const TRANSCRIPT_SELECT = {
  id: true,
  mediaItemId: true,
  source: true,
  status: true,
  attempts: true,
  segments: true,
  language: true,
  createdAt: true,
  updatedAt: true,
};
