import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { auditDeadlines, deadlineAuditMarkdown } from "../../tools/rules/deadline-audit.js";

test("reports every unclassified rule and keeps explicit absences separate from dates", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "ebb-deadline-audit-"));
  t.after(() => rm(root, { force: true, recursive: true }));
  await mkdir(join(root, "registry"));
  const file = join(root, "registry", "fixture.json");
  const rule = {
    ecosystem: "fixture",
    event: "deprecated",
    purl: "pkg:generic/example",
    summary: "Deprecated.",
    sources: [],
  };
  const reviewed = [
    { ...rule, id: "dated", deadline: "2016-04-26" },
    { ...rule, id: "stated", noDeadline: { reason: "vendor-states-no-date" } },
    { ...rule, id: "not-given", noDeadline: { reason: "vendor-gives-no-date" } },
  ];
  await writeFile(
    file,
    JSON.stringify({
      rules: [
        ...reviewed,
        { ...rule, id: "version", summary: "Deprecated since v6.0.0" },
        { ...rule, id: "research", event: "end-of-life" },
        {
          ...rule,
          id: "registry",
          purl: "pkg:npm/example",
          sources: [{ url: "https://registry.npmjs.org/example" }],
        },
      ],
    }),
  );
  await writeFile(join(root, "registry", "aliases.json"), "{}");

  const report = await auditDeadlines(root);
  assert.deepEqual(report.totals, {
    dated: 1,
    "vendor-states-no-date": 1,
    "vendor-gives-no-date": 1,
    "version-anchored": 1,
    "end-date-to-research": 1,
    "likely-no-vendor-date": 1,
  });
  assert.deepEqual(report.byEcosystem.fixture, {
    exactDay: 1,
    estimatedDay: 0,
    month: 0,
    noDeadline: 2,
    unresolved: 3,
  });
  assert.deepEqual(report.unresolvedByEvent, { deprecated: 2, "end-of-life": 1 });
  assert.deepEqual(report.byFile, { "registry/fixture.json": report.totals });
  assert.deepEqual(
    report.unresolved.map(({ id }) => id),
    ["version", "research", "registry"],
  );
  assert.match(deadlineAuditMarkdown(report), /\[version-anchored\]\([^)]*#version-anchored\)/);

  const command = fileURLToPath(new URL("../../tools/rules/deadline-audit.js", import.meta.url));
  const run = () =>
    spawnSync(process.execPath, [command, "--json", "--require-complete"], { cwd: root, encoding: "utf8" });
  const incomplete = run();
  assert.equal(incomplete.status, 1, incomplete.stderr);
  assert.deepEqual(JSON.parse(incomplete.stdout), report);
  await writeFile(file, JSON.stringify({ rules: reviewed }));
  const complete = run();
  assert.equal(complete.status, 0, complete.stderr);
  assert.deepEqual(JSON.parse(complete.stdout).unresolved, []);
});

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
