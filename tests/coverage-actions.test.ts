import assert from "node:assert/strict";
import { mkdtemp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, afterEach, beforeEach, describe } from "node:test";
import {
  assessAction,
  checkActionCoverage,
  EXIT_GAPS,
  formatCoverageText,
  majorCovered,
  parseActionsScope,
  versionCovered,
  type ExpectedAction,
  type InventoryMajor,
  type InventoryRelease,
  ACTIONS_COVERAGE_ISSUE_MARKER,
  actionPurl,
  actionRepo,
  actionSlug,
  coverageIssueMarker,
  coverageIssueTitle,
  formatCoverageIssueBody,
  formatCoverageTable,
  loadRegistryEndRules,
  parseActionsInventory,
  writeCoverageDoc,
  type ActionCoverage,
} from "../tools/coverage/actions.js";
import { check } from "../src/check.js";
import { type RegistryV2Rule } from "../src/registry.js";
import { aliasesFor, releasesToRecord, refreshActionsInventory } from "../tools/coverage/refresh-actions-inventory.js";
import { spawnSync } from "node:child_process";
import { rule as fixtureRule } from "./coverage-report/fixture.js";

const action = (over: Partial<ExpectedAction> & Pick<ExpectedAction, "action">): ExpectedAction => ({
  repoUrl: `https://github.com/${over.action.split("/").slice(0, 2).join("/")}`,
  ...over,
});

const baseRule = (over: Partial<RegistryV2Rule> & Pick<RegistryV2Rule, "id" | "vers" | "event">): RegistryV2Rule => ({
  ecosystem: "github-actions",
  purl: "pkg:github/actions/example",
  title: over.id,
  summary: over.id,
  severity: "high",
  replacement: "actions/example@v9 or later",
  sources: [{ title: "t", url: "https://example.com/", accessedAt: "2026-11-15" }],
  provenance: {
    observedAt: "2026-11-15",
    reviewedAt: "2026-11-15",
    reviewer: "unreviewed",
    method: "manual",
  },
  ...over,
});

const majors = (...entries: Array<[number, string]>): InventoryMajor[] =>
  entries.map(([major, using]) => ({ major, using, file: "action.yml" }));

test("a catch-all below the supported major covers older retired majors", () => {
  const rules = [
    baseRule({
      id: "github-actions.example.node20",
      purl: "pkg:github/actions/example",
      vers: "vers:semver/<5.0.0",
      event: "end-of-support",
    }),
  ];
  assert.equal(majorCovered(rules, "actions/example", 4), true);
  assert.equal(majorCovered(rules, "actions/example", 5), false);
  const result = assessAction(
    action({ action: "actions/example" }),
    majors([1, "node12"], [4, "node20"], [5, "node24"]),
    rules,
  );
  assert.equal(result.complete, true);
  assert.deepEqual(result.missingMajors, []);
});

test("an exact patch does not cover the major's N.0.0 probe", () => {
  const rules = [
    baseRule({
      id: "github-actions.example.exact",
      purl: "pkg:github/actions/example",
      vers: "vers:semver/1.2.3",
      event: "end-of-support",
    }),
  ];
  const result = assessAction(action({ action: "actions/example" }), majors([1, "node20"]), rules);
  assert.equal(result.complete, false);
  assert.deepEqual(result.missingMajors, ["1 (node20)"]);
});

test("a coverage limit does not hide a retired runtime the inventory lists", () => {
  const result = assessAction(
    action({
      action: "actions/typescript-action",
      coverageLimit: "Starter template.",
    }),
    majors([1, "node12"]),
    [],
  );
  assert.equal(result.complete, false);
  assert.equal(result.coverageLimit, "Starter template.");
  assert.deepEqual(result.missingMajors, ["1 (node12)"]);
});

test("a coverage limit stays complete when the inventory has no retired JavaScript runtime", () => {
  const composite = assessAction(
    action({ action: "actions/upload-pages-artifact", coverageLimit: "Composite action." }),
    majors([1, "composite"], [3, "composite"]),
    [],
  );
  const current = assessAction(
    action({ action: "actions/example", coverageLimit: "Nothing retired." }),
    majors([1, "node24"]),
    [],
  );
  assert.equal(composite.complete, true);
  assert.equal(current.complete, true);
  assert.deepEqual(current.missingMajors, []);
});

test("missing inventory is incomplete, including when a coverage limit is set", () => {
  const plain = assessAction(action({ action: "actions/example" }), undefined, []);
  const limited = assessAction(
    action({ action: "actions/example", coverageLimit: "Starter template." }),
    undefined,
    [],
  );
  assert.equal(plain.complete, false);
  assert.equal(limited.complete, false);
  assert.match(plain.gaps[0]?.detail ?? "", /missing from the reviewed inventory/);
  assert.match(formatCoverageText({ actions: [limited], complete: false }), /missing from the reviewed inventory/);
});

test("a supported node24 release is not flagged", () => {
  const result = assessAction(action({ action: "actions/example" }), majors([6, "node24"]), []);
  assert.equal(result.complete, true);
  assert.deepEqual(result.missingMajors, []);
});

test("a patch boundary is covered by the release list, not only the major tag", () => {
  const releases: InventoryRelease[] = [
    { version: "6.0.0", using: "node20", file: "action.yml" },
    { version: "6.1.0", using: "node20", file: "action.yml" },
    { version: "6.2.0", using: "node24", file: "action.yml" },
  ];
  const rules = [
    baseRule({
      id: "github-actions.setup-go.node20",
      purl: "pkg:github/actions/setup-go",
      vers: "vers:semver/<6.2.0",
      event: "end-of-support",
    }),
  ];
  const hidden = assessAction(action({ action: "actions/setup-go" }), majors([6, "node24"]), [], releases);
  assert.equal(hidden.complete, false);
  assert.deepEqual(hidden.missingMajors, ["6.0.0 (node20)", "6.1.0 (node20)"]);
  const covered = assessAction(action({ action: "actions/setup-go" }), majors([6, "node24"]), rules, releases);
  assert.equal(covered.complete, true);
  assert.equal(versionCovered(rules, "actions/setup-go", "6.0.0"), true);
  assert.equal(versionCovered(rules, "actions/setup-go", "6.1.0"), true);
  assert.equal(versionCovered(rules, "actions/setup-go", "6.2.0"), false);
});

test("releases are recorded only for a major whose runtime changes", () => {
  const recorded = releasesToRecord([
    { version: "5.0.0", using: "node20", file: "action.yml" },
    { version: "5.1.0", using: "node20", file: "action.yml" },
    { version: "6.0.0", using: "node20", file: "action.yml" },
    { version: "6.1.0", using: "node20", file: "action.yml" },
    { version: "6.2.0", using: "node24", file: "action.yml" },
  ]);
  assert.deepEqual(
    recorded.map((release) => release.version),
    ["6.0.0", "6.1.0", "6.2.0"],
  );
});

test("a CodeQL subpath shares the repository PURL identity", () => {
  const rules = [
    baseRule({
      id: "github-actions.codeql-action.node20",
      purl: "pkg:github/github/codeql-action",
      vers: "vers:semver/<4.0.0",
      event: "end-of-support",
    }),
  ];
  assert.equal(majorCovered(rules, "github/codeql-action/init", 3), true);
  assert.equal(majorCovered(rules, "github/codeql-action/analyze", 4), false);
  const scope = parseActionsScope({
    schemaVersion: "ebb.actions-scope.v1",
    reviewedAt: "2026-11-15",
    sources: [{ title: "t", url: "https://example.com/", accessedAt: "2026-11-15" }],
    actions: [{ action: "github/codeql-action/init", repoUrl: "https://github.com/github/codeql-action" }],
  });
  assert.equal(scope.actions[0]?.action, "github/codeql-action/init");
  assert.throws(
    () =>
      parseActionsScope({
        schemaVersion: "ebb.actions-scope.v1",
        reviewedAt: "2026-11-15",
        sources: [{ title: "t", url: "https://example.com/", accessedAt: "2026-11-15" }],
        actions: [{ action: "github/codeql-action/init", repoUrl: "https://github.com/github/codeql-action/init" }],
      }),
    /repoUrl must be https:\/\/github.com\/github\/codeql-action/,
  );
});

test("removed counts as an end event and a different purl does not", () => {
  const rules = [
    baseRule({
      id: "github-actions.other.removed",
      purl: "pkg:github/actions/other",
      vers: "vers:semver/<9.0.0",
      event: "removed",
    }),
  ];
  const result = assessAction(action({ action: "actions/example" }), majors([1, "node16"]), rules);
  assert.equal(result.complete, false);
  assert.match(formatCoverageText({ actions: [result], complete: false }), /missing majors: 1 \(node16\)/);
});

test("checkActionCoverage reads the reviewed scope and reports it complete", async () => {
  const report = await checkActionCoverage();
  assert.equal(report.actions.length, 43);
  assert.ok(
    report.actions.some((entry) => entry.action === "actions/checkout" && entry.complete && !entry.coverageLimit),
  );
  assert.equal(
    report.actions.some((entry) => entry.action === "github/codeql-action"),
    false,
  );
  for (const subpath of ["init", "autobuild", "analyze", "upload-sarif"]) {
    const entry = report.actions.find((item) => item.action === `github/codeql-action/${subpath}`);
    assert.ok(entry, subpath);
    assert.equal(entry.complete, true, subpath);
    assert.equal(entry.coverageLimit, undefined);
  }
  assert.ok(report.actions.some((entry) => entry.action === "actions/typescript-action" && entry.coverageLimit));
  assert.equal(
    report.actions.some((entry) => entry.action.startsWith("docker/") || entry.action.startsWith("softprops/")),
    false,
  );
  assert.equal(report.complete, true);
  assert.match(formatCoverageText(report), /All in-scope actions are complete/);
  assert.equal(EXIT_GAPS, 1);
});

test("new node20 rules record the passed removal date as end-of-support", async () => {
  const registry = JSON.parse(await readFile("registry/github-actions.json", "utf8")) as {
    rules: Array<{
      id: string;
      event: string;
      deadline?: string;
      replacement?: string;
      provenance: { reviewer: string; reviewedAt: string };
      sources: Array<{ accessedAt: string }>;
    }>;
  };
  const node20 = [
    "github-actions.ai-inference.node20",
    "github-actions.attest.node20",
    "github-actions.delete-package-versions.node20",
    "github-actions.dependency-review-action.node20",
    "github-actions.go-dependency-submission.node20",
  ];
  for (const id of node20) {
    const rule = registry.rules.find((entry) => entry.id === id);
    assert.ok(rule, id);
    assert.equal(rule.event, "end-of-support");
    assert.equal(rule.deadline, "2026-09-23");
    // Rules that pass the evidence gates record the gate version as reviewer.
    if (rule.provenance.reviewer.startsWith("ebb-gates@")) continue;
    // Rules reviewed for a successor or absence marker keep the new reviewer; the others stay as imported.
    const reviewed = rule.provenance.reviewer === "claude-agent";
    assert.ok(reviewed || rule.provenance.reviewer === "unreviewed", id);
    assert.equal(rule.provenance.reviewedAt, reviewed ? "2026-12-06" : "2026-11-15");
    assert.ok(
      rule.sources.every((source) =>
        (reviewed ? ["2026-11-15", "2026-12-06"] : ["2026-11-15"]).includes(source.accessedAt),
      ),
    );
  }
  const byId = (id: string) => registry.rules.find((entry) => entry.id === id)!;
  assert.match(byId("github-actions.ai-inference.node20").replacement ?? "", /@v2/);
  assert.match(byId("github-actions.attest.node20").replacement ?? "", /@v3/);
  assert.match(byId("github-actions.dependency-review-action.node20").replacement ?? "", /@v5/);
  assert.doesNotMatch(byId("github-actions.delete-package-versions.node20").replacement ?? "", /@v[1-5]/);
  assert.doesNotMatch(byId("github-actions.go-dependency-submission.node20").replacement ?? "", /@v[12]/);
  assert.equal(byId("github-actions.delete-package-versions.node12").deadline, "2023-08-14");
  assert.equal(byId("github-actions.go-dependency-submission.node16").deadline, "2024-11-12");
});

test("artifact v1/v2 and v3 keep separate removal deadlines", () => {
  const hit = (purl: string, version: string) => {
    const result = check(purl, version);
    return { rule: result.matches[0]?.ruleId, date: result.matches[0]?.date ?? null, status: result.status };
  };
  assert.deepEqual(hit("pkg:github/actions/upload-artifact", "1.0.0"), {
    rule: "github-actions.upload-artifact.v1-v2",
    date: "2024-06-30",
    status: "removed",
  });
  assert.deepEqual(hit("pkg:github/actions/upload-artifact", "2.9.0"), {
    rule: "github-actions.upload-artifact.v1-v2",
    date: "2024-06-30",
    status: "removed",
  });
  assert.deepEqual(hit("pkg:github/actions/upload-artifact", "3.0.0"), {
    rule: "github-actions.upload-artifact.retired",
    date: "2025-01-30",
    status: "removed",
  });
  assert.deepEqual(hit("pkg:github/actions/upload-artifact", "5.0.0"), {
    rule: "github-actions.upload-artifact.node20",
    date: "2026-09-23",
    status: "unsupported",
  });
  assert.equal(check("pkg:github/actions/upload-artifact", "6.0.0").status, "ok");
  assert.deepEqual(hit("pkg:github/actions/download-artifact", "2.0.0"), {
    rule: "github-actions.download-artifact.v1-v2",
    date: "2024-06-30",
    status: "removed",
  });
  assert.deepEqual(hit("pkg:github/actions/download-artifact", "3.0.0"), {
    rule: "github-actions.download-artifact.retired",
    date: "2025-01-30",
    status: "removed",
  });
});

test("removed Actions recommend a release that clears the service and runtime rules", () => {
  for (const [action, retired, supported] of [
    ["cache", "2.0.0", 5],
    ["upload-artifact", "1.0.0", 6],
    ["upload-artifact", "3.0.0", 6],
    ["download-artifact", "2.0.0", 7],
    ["download-artifact", "3.0.0", 7],
  ] as const) {
    const purl = `pkg:github/actions/${action}`;
    assert.equal(check(purl, retired).matches[0]?.replacement, `actions/${action}@v${supported} or later`);
    assert.equal(check(purl, `${supported}.0.0`).status, "ok");
  }
});

test("a moving major tag resolves to the exact release on the same commit", () => {
  assert.deepEqual(
    aliasesFor([
      { name: "v0", sha: "zero" },
      { name: "v0.1.0", sha: "zero" },
      { name: "v6", sha: "aaa" },
      { name: "v7.0.0", sha: "aaa" },
      { name: "v6.0.0", sha: "old" },
      { name: "v6.1.0", sha: "old" },
      { name: "v6.2.0", sha: "mid" },
      { name: "v6.5.0", sha: "aaa" },
    ]),
    [
      { major: 0, version: "0.1.0" },
      { major: 6, version: "6.5.0" },
    ],
  );
});

test("only the inventory job opens Actions coverage gap issues", async () => {
  const workflow = await readFile(".github/workflows/importers.yml", "utf8");
  assert.equal(workflow.split("Opening coverage gap issue for $slug").length - 1, 1);
  assert.match(workflow, /publish-inventory-pr\.js/);
});

test("checkActionCoverage fails closed when a retired major has no rule", async () => {
  const root = await mkdtemp(join(tmpdir(), "ebb-actions-coverage-"));
  try {
    await mkdir(join(root, "tools/coverage/expected"), { recursive: true });
    await mkdir(join(root, "registry"), { recursive: true });
    await writeFile(
      join(root, "tools/coverage/expected/github-actions.json"),
      JSON.stringify({
        schemaVersion: "ebb.actions-scope.v1",
        reviewedAt: "2026-11-15",
        sources: [{ title: "t", url: "https://example.com/", accessedAt: "2026-11-15" }],
        actions: [{ action: "actions/example", repoUrl: "https://github.com/actions/example" }],
      }),
    );
    await writeFile(
      join(root, "tools/coverage/expected/github-actions-inventory.json"),
      JSON.stringify({
        schemaVersion: "ebb.actions-inventory.v1",
        reviewedAt: "2026-11-15",
        retiredRuntimes: ["node12", "node16", "node20"],
        actions: {
          "actions/example": { majors: [{ major: 1, using: "node20", file: "action.yml" }] },
        },
      }),
    );
    await writeFile(
      join(root, "registry/github-actions.json"),
      JSON.stringify({ schemaVersion: "ebb.registry.v2", ecosystem: "github-actions", rules: [] }),
    );
    const report = await checkActionCoverage(root);
    assert.equal(report.complete, false);
    assert.deepEqual(report.actions[0]?.missingMajors, ["1 (node20)"]);
  } finally {
    await rm(root, { recursive: true, force: true });
  }
});

const rule = (id: string, fields: Partial<RegistryV2Rule> = {}): RegistryV2Rule =>
  fixtureRule(id, {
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

describe("refresh actions inventory scenarios", () => {
  type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

  const realFetch = globalThis.fetch;
  const realWrite = process.stdout.write;
  const savedToken = { GITHUB_TOKEN: process.env.GITHUB_TOKEN, GH_TOKEN: process.env.GH_TOKEN };
  let roots: string[] = [];
  let output = "";
  let requests: Array<{ url: string; init?: RequestInit | undefined }> = [];

  const text = (body: string, status = 200) => new Response(body, { status });
  const json = (value: unknown) => new Response(JSON.stringify(value));

  function stubFetch(handler: Handler): void {
    globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
      const url = String(input);
      requests.push({ url, init });
      return handler(url, init);
    }) as typeof fetch;
  }

  async function makeRoot(options: {
    actions: Array<{ action: string; coverageLimit?: string }>;
    inventory?: Record<string, unknown>;
    templates?: string[];
  }): Promise<string> {
    const root = await mkdtemp(join(tmpdir(), "ebb-refresh-inventory-"));
    roots.push(root);
    const expected = join(root, "tools/coverage/expected");
    await mkdir(expected, { recursive: true });
    await writeFile(
      join(expected, "github-actions.json"),
      JSON.stringify({
        schemaVersion: "ebb.actions-scope.v1",
        reviewedAt: "2026-01-01",
        sources: [{ title: "Source", url: "https://example.test/source", accessedAt: "2026-01-01" }],
        actions: options.actions.map((entry) => ({
          ...entry,
          repoUrl: `https://github.com/${entry.action.split("/").slice(0, 2).join("/")}`,
        })),
      }),
    );
    await writeFile(
      join(expected, "github-actions-inventory.json"),
      JSON.stringify({
        schemaVersion: "ebb.actions-inventory.v1",
        reviewedAt: "2026-01-01",
        retiredRuntimes: ["node12", "node16", "node20"],
        actions: options.inventory ?? {},
        ...(options.templates ? { templates: options.templates } : {}),
      }),
    );
    return root;
  }

  const readInventory = async (root: string) =>
    JSON.parse(await readFile(join(root, "tools/coverage/expected/github-actions-inventory.json"), "utf8")) as {
      reviewedAt: string;
      actions: Record<string, Record<string, unknown>>;
      templates?: string[];
    };

  beforeEach(() => {
    output = "";
    requests = [];
    delete process.env.GITHUB_TOKEN;
    delete process.env.GH_TOKEN;
    process.stdout.write = ((chunk: string | Uint8Array) => {
      output += String(chunk);
      return true;
    }) as typeof process.stdout.write;
  });

  afterEach(async () => {
    globalThis.fetch = realFetch;
    process.stdout.write = realWrite;
    for (const [key, value] of Object.entries(savedToken)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
    roots = [];
  });

  const action = (using: string | null) =>
    using === null ? "name: x\nruns:\n  steps: []\n" : `runs:\n  using: ${using}\n`;

  test("refresh records majors, release boundaries and aliases from tags and manifests", async () => {
    process.env.GITHUB_TOKEN = "token-123";
    const root = await makeRoot({
      actions: [{ action: "acme/widget", coverageLimit: "limit note" }, { action: "acme/mono/sub" }],
      templates: ["tpl"],
    });
    const filler = Array.from({ length: 96 }, (_, index) => ({
      name: `nightly-${index}`,
      commit: { sha: "f".repeat(40) },
    }));
    const manifests: Record<string, string> = {
      "acme/widget/v1/action.yml": action("node16"),
      "acme/widget/v1.0.0/action.yml": action("node16"),
      "acme/widget/v1.1.0/action.yml": action("node20"),
      "acme/widget/v2/action.yml": action("node24"),
      "acme/widget/v2.0.0/action.yml": action("node24"),
      "acme/widget/v3/action.yml": ": : not yaml [",
      "acme/widget/v4/action.yaml": action(null),
      "acme/mono/v1/sub/action.yml": action("node20"),
      "acme/mono/v1.0.0/sub/action.yaml": action("node20"),
    };
    stubFetch((url, init) => {
      const tagUrl = /api\.github\.com\/repos\/(.+)\/tags\?per_page=100&page=(\d+)$/.exec(url);
      if (tagUrl) {
        const repo = tagUrl[1];
        assert.equal(new Headers(init?.headers).get("authorization"), "Bearer token-123");
        if (repo === "acme/widget" && tagUrl[2] === "1") {
          return json([
            { name: "v1", commit: { sha: "AAA1" } },
            { name: "v1.0.0", commit: { sha: "aaa1" } },
            { name: "v1.1.0", commit: { sha: "bbb2" } },
            { name: "v2", commit: { sha: "ccc3" } },
            { name: "v2.0.0", commit: { sha: "ccc3" } },
            { name: "v3", commit: { sha: "ddd4" } },
            { name: "v4", commit: { sha: "eee5" } },
            { name: "v5", commit: { sha: "fff6" } },
            { name: "no-sha" },
            ...filler,
          ]);
        }
        if (repo === "acme/widget") return json([{ name: "v0.9.0", commit: { sha: "0009" } }]);
        return json([
          { name: "v1", commit: { sha: "1111" } },
          { name: "v1.0.0", commit: { sha: "1111" } },
        ]);
      }
      const raw = /raw\.githubusercontent\.com\/(.+)$/.exec(url);
      assert.ok(raw, url);
      const body = manifests[raw[1]!];
      return body === undefined ? text("missing", 404) : text(body);
    });

    assert.equal(await refreshActionsInventory(root), true);
    assert.match(output, /refreshed acme\/widget\n.*refreshed acme\/mono\/sub\n/su);

    const inventory = await readInventory(root);
    assert.match(inventory.reviewedAt, /^\d{4}-\d{2}-\d{2}$/u);
    assert.deepEqual(inventory.templates, ["tpl"]);
    const widget = inventory.actions["acme/widget"]!;
    assert.deepEqual(widget.majors, [
      { major: 1, using: "node16", file: "action.yml" },
      { major: 2, using: "node24", file: "action.yml" },
      { major: 3, using: null, file: "action.yml" },
      { major: 4, using: null, file: "action.yaml" },
    ]);
    assert.deepEqual(widget.retiredMajors, [{ major: 1, using: "node16", file: "action.yml" }]);
    assert.deepEqual(widget.aliases, [
      { major: 1, version: "1.0.0" },
      { major: 2, version: "2.0.0" },
    ]);
    assert.equal(widget.notes, "limit note");
    assert.deepEqual(
      (widget.releases as Array<{ version: string }>).map((release) => release.version),
      ["1.0.0", "1.1.0"],
    );
    const mono = inventory.actions["acme/mono/sub"]!;
    assert.deepEqual(mono.majors, [{ major: 1, using: "node20", file: "sub/action.yml" }]);
    assert.equal("releases" in mono, false);
    assert.equal("notes" in mono, false);
    assert.ok(requests.some(({ url }) => url.includes("page=2")));
    const rawHeaders = requests.find(({ url }) => url.includes("raw.githubusercontent"))?.init?.headers as Record<
      string,
      string
    >;
    assert.equal(rawHeaders["User-Agent"], "ebb-actions-inventory");

    // A second run against identical remote state leaves the file alone and keeps the notes.
    const before = await readFile(join(root, "tools/coverage/expected/github-actions-inventory.json"), "utf8");
    assert.equal(await refreshActionsInventory(root), false);
    assert.match(output, /inventory unchanged/u);
    assert.equal(await readFile(join(root, "tools/coverage/expected/github-actions-inventory.json"), "utf8"), before);
  });

  function isGithubApi(url: string): boolean {
    return new URL(url).hostname === "api.github.com";
  }

  test("refresh without a token sends no Authorization header and falls back to GH_TOKEN", async () => {
    const root = await makeRoot({ actions: [{ action: "acme/plain" }] });
    const seen: Array<string | null> = [];
    stubFetch((url, init) => {
      if (isGithubApi(url)) seen.push(new Headers(init?.headers).get("authorization"));
      return isGithubApi(url) ? json([]) : text("", 404);
    });
    await refreshActionsInventory(root);
    process.env.GH_TOKEN = "gh-456";
    await refreshActionsInventory(root);
    assert.deepEqual(seen, [null, "Bearer gh-456"]);
    const inventory = await readInventory(root);
    assert.deepEqual(inventory.actions["acme/plain"], { majors: [], retiredMajors: [] });
  });

  test("refresh surfaces HTTP failures from the tag listing and the manifest probe", async () => {
    const root = await makeRoot({ actions: [{ action: "acme/broken" }] });
    stubFetch(() => text("nope", 500));
    await assert.rejects(refreshActionsInventory(root), /tags\?per_page=100&page=1 failed: HTTP 500/u);

    stubFetch((url) => (isGithubApi(url) ? json([{ name: "v1", commit: { sha: "abc" } }]) : text("denied", 403)));
    await assert.rejects(
      refreshActionsInventory(root),
      /raw\.githubusercontent\.com\/acme\/broken\/v1\/action\.yml failed: HTTP 403/u,
    );
  });
});
