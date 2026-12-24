import mariadb from "mariadb";

const apply = process.argv.includes("--apply");

/** Extracts the legacy course description from a compatibility mapping row. */
export function legacyDescription(metadataJson) {
  try {
    const metadata =
      typeof metadataJson === "string"
        ? JSON.parse(metadataJson)
        : metadataJson;
    return String(metadata?.detail || "").trim() || null;
  } catch {
    return null;
  }
}

if (!apply) {
  console.log(
    "Dry run only. Would copy course-settings __map__ detail values into courses.description.",
  );
  console.log("Re-run with --apply after a verified database backup.");
  process.exit(0);
}

if (!process.env.DB_USER || !process.env.DB_PASSWORD) throw new Error('DB_USER and DB_PASSWORD are required.');
const pool = mariadb.createPool({
  host: String(process.env.DB_HOST || "127.0.0.1"),
  port: Number(process.env.DB_PORT || 3306),
  user: String(process.env.DB_USER),
  password: process.env.DB_PASSWORD,
  database: String(process.env.DB_NAME || "lms_enterprise"),
  connectionLimit: 1,
});

let connection;
try {
  connection = await pool.getConnection();
  const rows = await connection.query(
    "SELECT storage_path, metadata_json FROM learning_assets WHERE storage_path LIKE '__map__/course-settings/%'",
  );
  let changed = 0;
  for (const row of rows) {
    const courseId = Number(String(row.storage_path).split("/").pop());
    const description = legacyDescription(row.metadata_json);
    if (!Number.isInteger(courseId) || courseId <= 0 || !description) continue;
    const result = await connection.query(
      "UPDATE courses SET description = ? WHERE id = ? AND (description IS NULL OR description = '')",
      [description, courseId],
    );
    changed += Number(result.affectedRows || 0);
  }
  console.log(`Backfill complete. Updated ${changed} course description(s).`);
} finally {
  if (connection) connection.release();
  await pool.end();
}
