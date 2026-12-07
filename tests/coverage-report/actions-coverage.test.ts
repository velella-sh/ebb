import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import type { RegistryV2Rule } from "../../src/registry.js";
import {
  ACTIONS_COVERAGE_ISSUE_MARKER,
  actionPurl,
  actionRepo,
  actionSlug,
  assessAction,
  checkActionCoverage,
  coverageIssueMarker,
  coverageIssueTitle,
  formatCoverageIssueBody,
  formatCoverageTable,
  formatCoverageText,
  loadRegistryEndRules,
  parseActionsInventory,
  parseActionsScope,
  versionCovered,
  writeCoverageDoc,
  type ActionCoverage,
} from "../../tools/coverage/actions.js";
import { rule as baseRule } from "./fixture.js";

const rule = (id: string, fields: Partial<RegistryV2Rule> = {}): RegistryV2Rule =>
  baseRule(id, {
    ecosystem: "github-actions",
    purl: "pkg:github/acme/widget",
    vers: "vers:semver/<4.0.0",
    event: "end-of-support",
    deadline: "2026-09-23",
    sources: [{ title: "Vendor", url: "https://vendor.example.com/a", accessedAt: "2026-11-01" }],
    ...fields,
  });

const scope = (actions: unknown[] = [{ action: "acme/widget", repoUrl: "https://github.com/acme/widget" }]) => ({
  schemaVersion: "ebb.actions-scope.v1",
  reviewedAt: "2026-12-01",
  sources: [{ title: "t", url: "https://example.test", accessedAt: "2026-12-01" }],
  actions,
});
const inventory = (actions: Record<string, unknown> = {}) => ({
  schemaVersion: "ebb.actions-inventory.v1",
  reviewedAt: "2026-12-01",
  retiredRuntimes: ["node20"],
  actions,
});

test("identifier helpers normalise repository, slug and purl", () => {
  assert.equal(actionRepo("Acme/Widget/Sub"), "acme/widget");
  assert.throws(() => actionRepo("lonely"), /Invalid action identifier/u);
  assert.equal(actionSlug("acme/widget"), "acme-widget");
  assert.throws(() => actionSlug("Acme/Widget"), /Invalid action identifier/u);
  assert.equal(actionPurl("acme/widget/sub"), "pkg:github/acme/widget");
});

test("versionCovered ignores symbol rules, other components and non-end events", () => {
  const symbol = rule("symbol", {
    usage: [{ kind: "symbol", language: "javascript", module: "fs", symbol: "exists", shape: "call" } as never],
  });
  const other = rule("other", { purl: "pkg:github/acme/other" });
  const deprecated = rule("dep", { event: "deprecated" });
  assert.equal(versionCovered([symbol, other, deprecated], "acme/widget", "1.0.0"), false);
  assert.equal(versionCovered([rule("ok")], "acme/widget", "1.0.0"), true);
  assert.equal(versionCovered([rule("ok")], "acme/widget", "5.0.0"), false);
});

test("assessAction also probes recorded releases and keeps the coverage limit in the result", () => {
  const result = assessAction(
    { action: "acme/widget", repoUrl: "https://github.com/acme/widget", coverageLimit: "limited" },
    [{ major: 5, using: "node24", file: "action.yml" }],
    [rule("old", { vers: "vers:semver/<1.0.0" })],
    [
      { version: "5.0.1", using: "node20", file: "action.yml" },
      { version: "5.0.2", using: null, file: "action.yml" },
      { version: "5.0.3", using: "node16", file: "action.yml" },
    ],
  );
  assert.equal(result.complete, false);
  assert.equal(result.coverageLimit, "limited");
  assert.deepEqual(result.missingMajors, ["5.0.1 (node20)", "5.0.3 (node16)"]);
  assert.deepEqual(
    result.gaps.map((gap) => gap.major),
    [5, 5],
  );
});

test("parseActionsScope rejects malformed scope files", () => {
  assert.throws(() => parseActionsScope(null), /must be an object/u);
  assert.throws(() => parseActionsScope({ ...scope(), schemaVersion: "x" }), /schemaVersion/u);
  assert.throws(() => parseActionsScope({ ...scope(), reviewedAt: 1 }), /needs reviewedAt and sources/u);
  assert.throws(() => parseActionsScope({ ...scope(), sources: [{ title: "t" }] }), /needs reviewedAt and sources/u);
  assert.throws(() => parseActionsScope({ ...scope(), actions: [{ action: "a" }] }), /actions array/u);
  assert.throws(() => parseActionsScope({ ...scope(), actions: "no" }), /actions array/u);
  assert.throws(
    () => parseActionsScope(scope([{ action: "Bad Name", repoUrl: "https://github.com/bad" }])),
    /invalid action name/u,
  );
  const entry = { action: "acme/widget", repoUrl: "https://github.com/acme/widget" };
  assert.throws(() => parseActionsScope(scope([entry, entry])), /lists acme\/widget twice/u);
  assert.throws(
    () => parseActionsScope(scope([{ action: "acme/widget", repoUrl: "https://example.test/x" }])),
    /repoUrl must be https:\/\/github\.com\/acme\/widget/u,
  );
  assert.equal(parseActionsScope(scope(), "custom.json").actions.length, 1);
});

test("parseActionsInventory rejects malformed inventory files", () => {
  const major = { major: 1, using: null, file: "action.yml" };
  assert.throws(() => parseActionsInventory("x"), /must be an object/u);
  assert.throws(() => parseActionsInventory({ ...inventory(), schemaVersion: "v0" }), /schemaVersion/u);
  assert.throws(
    () => parseActionsInventory({ ...inventory(), retiredRuntimes: "no" }),
    /reviewedAt and retiredRuntimes/u,
  );
  assert.throws(() => parseActionsInventory({ ...inventory(), reviewedAt: 5 }), /reviewedAt and retiredRuntimes/u);
  assert.throws(() => parseActionsInventory({ ...inventory(), actions: [] }), /actions object/u);
  assert.throws(() => parseActionsInventory({ ...inventory(), actions: null }), /actions object/u);
  assert.throws(() => parseActionsInventory(inventory({ a: null })), /entry a needs a majors array/u);
  assert.throws(() => parseActionsInventory(inventory({ a: { majors: "x" } })), /needs a majors array/u);
  assert.throws(() => parseActionsInventory(inventory({ a: { majors: [{ major: "1" }] } })), /malformed major/u);
  assert.throws(() => parseActionsInventory(inventory({ a: { majors: [null] } })), /malformed major/u);
  assert.throws(
    () =>
      parseActionsInventory(
        inventory({ a: { majors: [major], releases: [{ version: "1", using: null, file: "f" }] } }),
      ),
    /malformed releases/u,
  );
  assert.throws(() => parseActionsInventory(inventory({ a: { majors: [major], releases: 3 } })), /malformed releases/u);
  assert.throws(
    () => parseActionsInventory(inventory({ a: { majors: [major], releases: [7] } })),
    /malformed releases/u,
  );
  for (const aliases of [
    "x",
    [null],
    [{ major: 1.5, version: "1.0.0" }],
    [{ major: 1, version: "1" }],
    [{ major: 1, version: 2 }],
  ]) {
    assert.throws(() => parseActionsInventory(inventory({ a: { majors: [major], aliases } })), /malformed alias/u);
  }
  const good = parseActionsInventory(
    inventory({
      a: {
        majors: [major],
        releases: [{ version: "1.0.0", using: "node20", file: "f" }],
        aliases: [{ major: 1, version: "1.0.0" }],
      },
    }),
    "custom.json",
  );
  assert.equal(Object.keys(good.actions).length, 1);
});

async function tempRoot(options: { registry?: unknown; inventory?: unknown; scope?: unknown } = {}): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "ebb-actions-cov-"));
  await mkdir(join(root, "tools/coverage/expected"), { recursive: true });
  await mkdir(join(root, "registry"), { recursive: true });
  await writeFile(join(root, "tools/coverage/expected/github-actions.json"), JSON.stringify(options.scope ?? scope()));
  await writeFile(
    join(root, "tools/coverage/expected/github-actions-inventory.json"),
    JSON.stringify(
      options.inventory ??
        inventory({ "acme/widget": { majors: [{ major: 2, using: "node20", file: "action.yml" }] } }),
    ),
  );
  await writeFile(
    join(root, "registry/github-actions.json"),
    JSON.stringify(
      options.registry ?? { schemaVersion: "ebb.registry.v2", ecosystem: "github-actions", rules: [rule("end")] },
    ),
  );
  return root;
}

test("checkActionCoverage and loadRegistryEndRules work against a synthetic root", async () => {
  const root = await tempRoot();
  try {
    assert.equal((await loadRegistryEndRules(root)).length, 1);
    const report = await checkActionCoverage(root);
    assert.equal(report.complete, true);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
  const uncovered = await tempRoot({
    registry: { schemaVersion: "ebb.registry.v2", ecosystem: "github-actions", rules: [] },
  });
  try {
    const report = await checkActionCoverage(uncovered);
    assert.equal(report.complete, false);
    assert.deepEqual(report.actions[0]?.missingMajors, ["2 (node20)"]);
  } finally {
    await rm(uncovered, { recursive: true, force: true });
  }
  const missingInventory = await tempRoot({ inventory: inventory() });
  try {
    const report = await checkActionCoverage(missingInventory);
    assert.match(report.actions[0]!.gaps[0]!.detail, /missing from the reviewed inventory/u);
  } finally {
    await rm(missingInventory, { recursive: true, force: true });
  }
  const invalid = await tempRoot({ registry: { schemaVersion: "bad" } });
  try {
    await assert.rejects(loadRegistryEndRules(invalid), /registry\/github-actions\.json is invalid/u);
  } finally {
    await rm(invalid, { recursive: true, force: true });
  }
});

const gapped: ActionCoverage = {
  action: "acme/widget",
  slug: "acme-widget",
  complete: false,
  missingMajors: ["1 (node16)"],
  gaps: [
    { action: "acme/widget", major: 1, using: "node16", detail: "major gap" },
    { action: "acme/widget", major: 0, using: "", detail: "inventory gap" },
  ],
};
const limited: ActionCoverage = {
  action: "acme/limited",
  slug: "acme-limited",
  complete: true,
  coverageLimit: "template only",
  missingMajors: [],
  gaps: [],
};
const complete: ActionCoverage = {
  action: "acme/done",
  slug: "acme-done",
  complete: true,
  missingMajors: [],
  gaps: [],
};

test("text, table and issue formatters cover every status", () => {
  const report = { actions: [gapped, limited, complete], complete: false };
  const text = formatCoverageText(report);
  assert.match(text, /acme\/widget: gaps\n {2}missing majors: 1 \(node16\)\n {2}inventory gap\n/u);
  assert.doesNotMatch(text, /major gap/u);
  assert.match(text, /acme\/limited: complete \(documented limit\)\n {2}template only/u);
  assert.match(text, /acme\/done: complete\n/u);
  assert.match(text, /Coverage incomplete\./u);
  assert.match(formatCoverageText({ actions: [complete], complete: true }), /All in-scope actions are complete\./u);

  const table = formatCoverageTable(report);
  assert.match(table, /\| acme\/widget \| gaps \| 1 \(node16\) \|/u);
  assert.match(table, /\| acme\/limited \| limit \| — \|/u);
  assert.match(table, /\| acme\/done \| complete \| — \|/u);

  assert.equal(coverageIssueTitle("acme/widget"), "actions coverage gap: acme/widget");
  assert.equal(coverageIssueMarker("acme/widget"), `${ACTIONS_COVERAGE_ISSUE_MARKER} action=acme/widget`);
  const body = formatCoverageIssueBody(gapped);
  assert.match(body, /### Missing end rules\n\n- \[ \] `1 \(node16\)`/u);
  assert.match(body, /### Other gaps\n\n- \[ \] inventory gap/u);
  assert.doesNotMatch(formatCoverageIssueBody(complete), /### Missing|### Other/u);
});

test("writeCoverageDoc replaces the generated table and rejects missing markers", async () => {
  const root = await mkdtemp(join(tmpdir(), "ebb-actions-doc-"));
  try {
    const path = join(root, "coverage.md");
    await writeFile(path, "a\n<!-- actions-coverage:begin -->\nold\n<!-- actions-coverage:end -->\nz\n");
    await writeCoverageDoc({ actions: [complete], complete: true }, path);
    const next = await readFile(path, "utf8");
    assert.match(next, /\| acme\/done \| complete \| — \|\n\n<!-- actions-coverage:end -->\nz\n$/u);
    assert.doesNotMatch(next, /old/u);
    await writeFile(path, "<!-- actions-coverage:end -->\n<!-- actions-coverage:begin -->");
    await assert.rejects(writeCoverageDoc({ actions: [], complete: true }, path), /missing actions-coverage markers/u);
    await writeFile(path, "plain");
    await assert.rejects(writeCoverageDoc({ actions: [], complete: true }, path), /missing actions-coverage markers/u);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

test("the CLI prints the report and exits 0 when the reviewed inventory is covered", () => {
  const result = spawnSync(process.execPath, ["dist/tools/coverage/actions.js"], { encoding: "utf8" });
  assert.match(result.stdout, /^Official Actions coverage/u);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /All in-scope actions are complete\./u);
});
