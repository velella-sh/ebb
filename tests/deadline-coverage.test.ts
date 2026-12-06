import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { auditDeadlines } from "../tools/deadline-audit.js";

test("every lifecycle rule in registry/ has a deadline or explicit noDeadline", async () => {
  const report = await auditDeadlines();
  assert.deepEqual(report.unresolved, []);
});

test("deadline coverage gate flags a rule with neither deadline nor noDeadline", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ebb-deadline-coverage-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  await mkdir(join(root, "registry"));
  await writeFile(join(root, "registry", "aliases.json"), "{}");
  await writeFile(
    join(root, "registry", "fixture.json"),
    JSON.stringify({
      rules: [
        {
          id: "fixture.missing.deadline",
          event: "deprecated",
          purl: "pkg:generic/example",
          summary: "Deprecated.",
          sources: [],
        },
      ],
    }),
  );

  const report = await auditDeadlines(root);
  assert.deepEqual(
    report.unresolved.map(({ id }) => id),
    ["fixture.missing.deadline"],
  );
});
