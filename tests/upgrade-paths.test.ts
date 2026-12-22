import assert from "node:assert/strict";
import { test } from "node:test";
import type { CompatibilityRow, CompatibilityTable } from "../src/compat.js";
import { upgradePaths, type UpgradePathsOptions, type UpgradePathsResult } from "../src/index.js";
import { measureUpgradePaths } from "../bench/upgrade-paths.bench.js";

const asOf = "2026-12-22";
const source = { url: "https://example.com/compat", title: "Compatibility", accessedAt: asOf };
const supported = [{ from: "2025-01-01", to: "2029-01-01" }];
const windows = (versions: string[]) => Object.fromEntries(versions.map((version) => [version, supported]));
const component = (purl: string, versions: string[]) => ({ purl, versions, windows: windows(versions) });
const APP = "pkg:generic/app";
const RUNTIME = "pkg:generic/runtime";
const row = (subjectVers: string, requires: string): CompatibilityRow => ({
  subject: APP,
  subjectVers,
  requires: [{ purl: RUNTIME, vers: requires }],
  kind: "documented",
  source,
});
const table = (...rows: CompatibilityRow[]): CompatibilityTable[] => [{ schemaVersion: "ebb.compat.v1", rows }];
const bridged = table(
  row("vers:semver/1.0.0", "vers:semver/>=1.0.0|<2.0.0"),
  row("vers:semver/1.1.0", "vers:semver/>=1.0.0|<3.0.0"),
  row("vers:semver/2.0.0", "vers:semver/2.0.0"),
);
const base: UpgradePathsOptions = {
  asOf,
  components: [component(APP, ["1.0.0", "1.1.0", "2.0.0"]), component(RUNTIME, ["1.0.0", "2.0.0"])],
  start: { [APP]: "1.0.0", [RUNTIME]: "1.0.0" },
  target: { [RUNTIME]: "2.0.0" },
  tables: bridged,
};
const changes = (result: UpgradePathsResult) =>
  result.paths[0]?.steps.map((step) => step.changes.map((c) => `${c.purl.split("/")[1]}@${c.to}`).join("+"));
const reasons = (result: UpgradePathsResult) => new Set(result.blockers.map((blocker) => blocker.reason));

test("rejects the direct step and finds the bridge with per-edge evidence", () => {
  const result = upgradePaths(base);
  assert.equal(result.status, "found");
  assert.equal(result.complete, true);
  assert.deepEqual(changes(result), ["app@1.1.0", "runtime@2.0.0"]);
  assert.ok(result.paths[0]?.steps.every((step) => step.evidence.length > 0));
  const blocked = result.blockers.find((blocker) => blocker.reason === "incompatible");
  assert.deepEqual(blocked?.pair, [
    { purl: APP, version: "1.0.0" },
    { purl: RUNTIME, version: "2.0.0" },
  ]);
  assert.deepEqual(blocked?.sources, [source]);
});

test("removing the bridge row reports missing evidence, not impossibility", () => {
  const [first, , last] = bridged[0]!.rows;
  const result = upgradePaths({ ...base, tables: table(first!, last!) });
  assert.equal(result.status, "insufficient-evidence");
  assert.equal(result.complete, false);
  assert.ok(reasons(result).has("missing-evidence"));
});

test("distinguishes no route, budget exhaustion and downgrade", () => {
  const stuck = upgradePaths({ ...base, tables: table(row("vers:semver/>=1.0.0", "vers:semver/1.0.0")) });
  assert.equal(stuck.status, "no-route");
  assert.equal(stuck.complete, true);
  const short = upgradePaths({ ...base, maxStates: 1 });
  assert.equal(short.status, "budget-exhausted");
  assert.equal(short.complete, false);
  const down = upgradePaths({ ...base, start: { [APP]: "1.0.0", [RUNTIME]: "2.0.0" }, target: { [RUNTIME]: "1.0.0" } });
  assert.equal(down.status, "no-route");
  assert.ok(reasons(down).has("downgrade"));
  assert.equal(upgradePaths({ ...base, target: { [RUNTIME]: "9.0.0" } }).status, "insufficient-evidence");
});

test("leaves an expired start but rejects expired and unknown intermediates", () => {
  const app = component(APP, ["1.0.0", "1.1.0"]);
  const expired = [{ from: "2020-01-01", to: "2021-01-01" }];
  const options = {
    ...base,
    components: [{ ...app, windows: { "1.0.0": expired, "1.1.0": supported } }, component(RUNTIME, ["1.0.0", "2.0.0"])],
  };
  const leaving = upgradePaths(options);
  assert.equal(leaving.status, "found");
  assert.equal(leaving.startSupport.find((entry) => entry.purl === APP)?.support, "expired");
  const dead = {
    ...options,
    components: [{ ...app, windows: { "1.0.0": supported, "1.1.0": expired } }, options.components[1]!],
  };
  assert.ok(reasons(upgradePaths(dead)).has("expired"));
  assert.equal(upgradePaths(dead).paths.length, 0);
  assert.equal(upgradePaths({ ...dead, allowUnsupportedIntermediates: true }).status, "found");
  const unknown = { ...options, components: [{ ...app, windows: {} }, options.components[1]!] };
  assert.equal(upgradePaths(unknown).status, "insufficient-evidence");
});

test("honors vendor jump restrictions, stable intermediaries and cited joint changes", () => {
  const app = component(APP, ["1.0.0", "2.0.0-rc.1", "2.0.0", "3.0.0"]);
  const options: UpgradePathsOptions = {
    asOf,
    components: [app],
    start: { [APP]: "1.0.0" },
    target: { [APP]: "3.0.0" },
    tables: [],
  };
  assert.deepEqual(changes(upgradePaths(options)), ["app@3.0.0"]);
  const stepped = upgradePaths({
    ...options,
    components: [{ ...app, noSkip: { segment: "major", source } }],
  });
  assert.deepEqual(changes(stepped), ["app@2.0.0", "app@3.0.0"]);
  assert.ok(reasons(stepped).has("jump-restricted"));

  const lockstep = table(row("vers:semver/1.0.0", "vers:semver/1.0.0"), row("vers:semver/2.0.0", "vers:semver/2.0.0"));
  const joint = { ...base, target: { [APP]: "2.0.0" }, tables: lockstep };
  assert.equal(upgradePaths(joint).paths.length, 0);
  const together = upgradePaths({ ...joint, simultaneous: [{ purls: [APP, RUNTIME], source }] });
  assert.deepEqual(changes(together), ["app@2.0.0+runtime@2.0.0"]);
});

test("offers the shortest and the fewest-component route when they differ", () => {
  const [a, b, c, d] = ["a", "b", "c", "d"].map((name) => `pkg:generic/${name}`) as [string, string, string, string];
  const needs = (...requires: string[]): CompatibilityRow => ({
    subject: a,
    subjectVers: "vers:semver/2.0.0",
    requires: requires.map((purl) => ({ purl, vers: "vers:semver/2.0.0" })),
    kind: "documented",
    source,
  });
  const result = upgradePaths({
    asOf,
    components: [a, b, c, d].map((purl) => component(purl, ["1.0.0", "2.0.0"])),
    start: { [a]: "1.0.0", [b]: "1.0.0", [c]: "1.0.0", [d]: "1.0.0" },
    target: { [a]: "2.0.0" },
    tables: table(needs(b), needs(c, d), {
      subject: a,
      subjectVers: "vers:semver/1.0.0",
      requires: [],
      kind: "documented",
      source,
    }),
    simultaneous: [{ purls: [a, c, d], source }],
  });
  assert.deepEqual(
    result.paths.map((path) => [path.objectives, path.stepCount, path.changedComponents.length]),
    [
      [["shortest"], 1, 3],
      [["fewest-changes"], 2, 2],
    ],
  );
});

test("search matches an exhaustive oracle, replays every edge and bounds high fan-out", () => {
  const summary = measureUpgradePaths(1);
  assert.equal(summary.matchesOracle, true);
  assert.equal(summary.replays, true);
  assert.equal(summary.fanOutStatus, "budget-exhausted");
  assert.equal(summary.cyclicStatus, "found");
});
