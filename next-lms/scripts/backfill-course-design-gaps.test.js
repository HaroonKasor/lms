const { spawnSync } = require("node:child_process");
const path = require("node:path");

test("course design-gap backfill is dry-run by default", () => {
  const result = spawnSync(
    process.execPath,
    [path.join(__dirname, "backfill-course-design-gaps.mjs")],
    {
      encoding: "utf8",
    },
  );
  expect(result.status).toBe(0);
  expect(result.stdout).toContain("Dry run only");
});
