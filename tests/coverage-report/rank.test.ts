import assert from "node:assert/strict";
import { test } from "node:test";
import type { RegistryV2 } from "../../src/registry.js";
import { rankGaps, type RankInputs } from "../../tools/coverage/rank.js";
import type { ExpectedRuntime } from "../../tools/coverage/runtimes.js";
import { fingerprint } from "../../tools/importers/diff.js";
import type { DraftRegistry } from "../../tools/importers/types.js";
import { asOf, oldSource, rule } from "./fixture.js";

const registry = (ecosystem: string, rules: RegistryV2["rules"] = []): RegistryV2 => ({
  schemaVersion: "ebb.registry.v2",
  ecosystem,
  rules,
});
const source = { title: "Vendor", url: oldSource, accessedAt: asOf };
const stale = rule("stale", { event: "deprecated", replacement: "legacy" });
const draft = (id: string, purl: string, deadline: string) =>
  rule(id, {
    ecosystem: "go",
    purl,
    vers: "vers:golang/*",
    event: "deprecated",
    deadline,
    sources: [source],
  });
const open = draft("wanted", "pkg:golang/example.com/wanted", "2026-11-29");
const acknowledged = draft("acknowledged", "pkg:golang/example.com/acknowledged", "2026-11-29");
const shipped = draft("shipped", "pkg:golang/example.com/shipped", "2026-11-29");
const recordedDraft = (ecosystem: string, rules: DraftRegistry["rules"]): DraftRegistry => ({
  ecosystem,
  importer: ecosystem,
  observedAt: asOf,
  rules,
  notes: [],
});
const line: ExpectedRuntime["lines"][number] = {
  id: "1",
  lineVers: "vers:semver/>=1.0.0|<2.0.0",
  sampleVersion: "1.1.0",
  status: "ended",
  end: { date: "2026-11-27", precision: "day" },
};
const runtime: ExpectedRuntime = {
  runtime: "nodejs",
  purl: "pkg:generic/nodejs",
  registry: "nodejs.json",
  scheduleUrl: oldSource,
  reviewedAt: asOf,
  sources: [source],
  lines: [line],
};
const inventoryItem = (key: string, boundary?: string) => ({
  key,
  component: "pkg:generic/database",
  reason: "Vendor boundary",
  evidence: oldSource,
  registry: "database.json",
  batch: "gaps-to-rules-4" as const,
  ...(boundary ? { boundary } : {}),
});
const common: RankInputs = {
  asOf,
  registries: [
    { ...registry("nodejs", [stale]), freshness: { maxReviewAgeDays: 10 } },
    registry("go", [shipped]),
    registry("npm"),
  ],
  runtimes: [runtime, { ...runtime, runtime: "linux", purl: "pkg:generic/linux", registry: "infrastructure.json" }],
  sources: new Map(),
  drafts: [
    { file: "go.json", draft: recordedDraft("go", [open, shipped, acknowledged]) },
    { file: "npm.json", draft: recordedDraft("npm", [draft("npm", "pkg:npm/example", "2026-11-29")]) },
  ],
  acknowledged: { "go:acknowledged": fingerprint(acknowledged) },
  issues: [
    { number: 7, state: "OPEN", body: "<!-- ebb-rule-candidate: wanted -->" },
    { number: 5, state: "closed", body: "<!-- ebb-rule-candidate: wanted -->" },
  ],
  baseline: [
    { kind: "stale-rule", key: "stale" },
    { kind: "dead-source", key: "disappeared" },
  ],
  inventory: [inventoryItem("unknown"), inventoryItem("near", "2026-12-01"), inventoryItem("month-only", "2026-12")],
};

test("ranks reproducibly and excludes other tracks, acknowledged drafts and closed requests", () => {
  const result = rankGaps(common);
  assert.equal(result.baseline, 2);
  assert.equal(result.absentFromCheckout, 1);
  assert.deepEqual(
    result.rows.map(({ key, score }) => [key, score]),
    [
      ["go:wanted", 376],
      ["linux/1/missing-rule", 367],
      ["stale", 367],
      ["near", 364],
      ["month-only", 1],
      ["unknown", 1],
    ],
  );
  assert.equal(result.top[0]?.draftFile, "go.json");
  assert.deepEqual(result.top[0]?.requestNumbers, [7]);
  assert.ok(result.top.every(({ registry, batch }) => registry && batch));
  assert.deepEqual(rankGaps({ ...common, inventory: [...common.inventory].reverse() }).rows, result.rows);
});

test("a matching phase and day must cover the whole inventory range", () => {
  const target = {
    ...inventoryItem("dated", "2027-01-31"),
    coveredBy: {
      event: "scheduled-end-of-life" as const,
      deadline: "2027-01-31",
      vers: "vers:semver/>=2.0.0|<3.0.0",
    },
  };
  const partial = rule("partial", { ecosystem: "database", purl: target.component, vers: "vers:semver/2.0.0" });
  const inputs = { ...common, inventory: [target] };
  const surviving = rankGaps({ ...inputs, registries: [...common.registries, registry("database", [partial])] });
  assert.ok(surviving.rows.some(({ key }) => key === "dated"));
  const complete = { ...partial, vers: target.coveredBy.vers };
  const resolved = rankGaps({ ...inputs, registries: [...common.registries, registry("database", [complete])] });
  assert.ok(!resolved.rows.some(({ key }) => key === "dated"));
});
