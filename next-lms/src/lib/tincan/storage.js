import path from "path";

/**
 * Server-only package storage.  Do not place TinCan packages below public/:
 * every package file must be authorized by the /content route before serving.
 */
export function getTinCanStorageDir() {
  const configured = String(process.env.TINCAN_STORAGE_DIR || "").trim();
  return path.resolve(
    configured || path.join(process.cwd(), "storage", "tincan"),
  );
}

export function getTinCanPackageDir(contentId) {
  return path.resolve(getTinCanStorageDir(), String(contentId || ""));
}

export function getTinCanContentPath(filePath) {
  const relative = path
    .relative(getTinCanStorageDir(), filePath)
    .replace(/\\/g, "/");
  if (!relative || relative.startsWith("../") || path.isAbsolute(relative))
    return "";
  return `content/${relative}`;
}
