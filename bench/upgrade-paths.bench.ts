import { pathToFileURL } from "node:url";
import type { CompatibilityRow, CompatibilityTable } from "../src/compat.js";
import { upgradePaths, type UpgradePathsOptions } from "../src/index.js";

const asOf = "2026-12-22";
const source = { url: "https://example.com/compat", title: "Compatibility", accessedAt: asOf };
const majors = [1, 2, 3, 4];
const versions = majors.map((major) => `${major}.0.0`);
const component = (purl: string) => ({
  purl,
  versions,
  windows: Object.fromEntries(versions.map((version) => [version, [{ from: "2025-01-01", to: "2029-01-01" }]])),
});
const row = (subject: string, major: number, other: string, allowed: number[]): CompatibilityRow => ({
  subject,
  subjectVers: `vers:semver/${major}.0.0`,
  requires: [{ purl: other, vers: `vers:semver/${allowed.map((value) => `${value}.0.0`).join("|")}` }],
  kind: "documented",
  source,
});
const A = "pkg:generic/a";
const B = "pkg:generic/b";
// Mutual (cyclic) requirements: each side accepts the other within one major.
const rows = majors.flatMap((major) => {
  const near = majors.filter((value) => Math.abs(value - major) <= 1);
  return [row(A, major, B, near), row(B, major, A, near)];
});
const tables: CompatibilityTable[] = [{ schemaVersion: "ebb.compat.v1", rows }];
const input: UpgradePathsOptions = {
  asOf,
  components: [component(A), component(B)],
  start: { [A]: "1.0.0", [B]: "1.0.0" },
  target: { [A]: "4.0.0", [B]: "4.0.0" },
  tables,
};

/** Exhaustive depth-first minimum step count, independent of the search under test. */
function oracle(a: number, b: number): number {
  if (a === 4 && b === 4) return 0;
  const next = [
    ...majors.filter((value) => value > a).map((value) => [value, b] as const),
    ...majors.filter((value) => value > b).map((value) => [a, value] as const),
  ].filter(([x, y]) => Math.abs(x - y) <= 1);
  return Math.min(...next.map(([x, y]) => 1 + oracle(x, y)));
}

export interface UpgradePathsBenchmark {
  medianMs: number;
  visitedStates: number;
  matchesOracle: boolean;
  replays: boolean;
  fanOutStatus: string;
  cyclicStatus: string;
}

/** Measure a cyclic graph against an exhaustive oracle and a high fan-out budget. */
export function measureUpgradePaths(iterations = 5): UpgradePathsBenchmark {
  const durations: number[] = [];
  let result = upgradePaths(input);
  for (let index = 0; index < iterations; index++) {
    const start = process.hrtime.bigint();
    result = upgradePaths(input);
    durations.push(Number(process.hrtime.bigint() - start) / 1_000_000);
  }
  durations.sort((left, right) => left - right);
  const path = result.paths[0];
  const replays = !!path?.steps.every((step) => {
    const from = Object.fromEntries(step.from.map((s) => [s.purl, s.version]));
    const to = Object.fromEntries(step.to.map((s) => [s.purl, s.version]));
    return upgradePaths({ ...input, start: from, target: to }).paths[0]?.stepCount === 1;
  });
  const wide = Array.from({ length: 6 }, (_, index) => component(`pkg:generic/w${index}`));
  const fanOut = upgradePaths({
    asOf,
    components: wide,
    start: Object.fromEntries(wide.map((c) => [c.purl, "1.0.0"])),
    target: Object.fromEntries(wide.map((c) => [c.purl, "4.0.0"])),
    tables: [],
    maxStates: 50,
  });
  return {
    medianMs: Number((durations[Math.floor(durations.length / 2)] ?? 0).toFixed(4)),
    visitedStates: result.visitedStates,
    matchesOracle: path?.stepCount === oracle(1, 1),
    replays,
    fanOutStatus: fanOut.status,
    cyclicStatus: result.status,
  };
}

if (process.argv[1] !== undefined && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const summary = measureUpgradePaths();
  if (!summary.matchesOracle || !summary.replays) throw new Error("Upgrade paths no longer match the oracle.");
  console.log(JSON.stringify(summary, null, 2));
}
