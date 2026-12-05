import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { draftDeclaration } from "../../tools/declared/draft.js";

const policy = "https://github.com/example/tool/blob/0123456789abcdef0123456789abcdef01234567/SECURITY.md";
const dated = "| Version | Active ends | LTS ends |\n| --- | --- | --- |\n| 2.x | December 3, 2025 | 2027-01-15 |\n";

test("the draft command parses exact dates and validates its JSON with the shipped validator", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-support-table-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const table = join(dir, "support.md");
  await writeFile(table, dated);
  const result = spawnSync(process.execPath, ["dist/tools/declared/draft.js", "npm", "@example/tool", table, policy], {
    encoding: "utf8",
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout).lines, [
    {
      versions: "vers:npm/>=2.0.0|<3.0.0-0",
      endOfActiveSupport: "2025-12-03",
      endOfSupport: "2027-01-15",
    },
  ]);
  assert.ok(result.stderr.includes(`2025-12-03: ${policy}`));
  assert.ok(result.stderr.includes(`2027-01-15: ${policy}`));
});

test("status-only, malformed and partial-date tables fail closed", () => {
  assert.match(
    draftDeclaration("pypi", "example", "| Version | Supported |\n| --- | --- |\n| 2.x | Yes |", policy).reason ?? "",
    /status without dates/u,
  );
  assert.match(draftDeclaration("pypi", "example", "Every release is supported.", policy).reason ?? "", /no readable/u);
  assert.match(
    draftDeclaration("pypi", "example", dated.replace("2027-01-15", "January 2027"), policy).omissions?.join(", ") ??
      "",
    /no exact/u,
  );
  assert.match(
    draftDeclaration("pypi", "example", dated.replace("2027-01-15", "February 29, 2027"), policy).omissions?.join(
      ", ",
    ) ?? "",
    /no exact/u,
  );
  assert.match(
    draftDeclaration("pypi", "example", dated.replace("2.x", "unknown"), policy).reason ?? "",
    /unreadable range/u,
  );
});
