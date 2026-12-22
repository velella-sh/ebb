import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { optimizeSupport, type SupportOptimizerOptions } from "../src/index.js";

interface OracleFixture {
  input: SupportOptimizerOptions;
  expected: {
    rankedCount: number;
    bestIdentity: string;
    bestDays: number;
    ranked: { identity: string; guaranteedDays: number }[];
  };
}

export interface SupportOptimizerBenchmark {
  iterations: number;
  medianMs: number;
  peakRssKiB: number;
  visitedStates: number;
  rankedCount: number;
  oracleCount: number;
  matchesOracle: boolean;
}

/** Measure the bounded search against the frozen exhaustive oracle fixture. */
export function measureSupportOptimizer(iterations = 25): SupportOptimizerBenchmark {
  const fixture = JSON.parse(readFileSync("bench/fixtures/support-optimizer-oracle.json", "utf8")) as OracleFixture;
  for (let index = 0; index < 3; index++) optimizeSupport(fixture.input);
  const durations: number[] = [];
  let result: ReturnType<typeof optimizeSupport> | undefined;
  for (let index = 0; index < iterations; index++) {
    const start = process.hrtime.bigint();
    result = optimizeSupport(fixture.input);
    durations.push(Number(process.hrtime.bigint() - start) / 1_000_000);
  }
  durations.sort((left, right) => left - right);
  const medianMs = Number((durations[Math.floor(durations.length / 2)] ?? 0).toFixed(4));
  const ranked = result?.ranked ?? [];
  const matchesOracle =
    ranked.length === fixture.expected.rankedCount &&
    ranked.every(
      (tuple, index) =>
        tuple.identity === fixture.expected.ranked[index]?.identity &&
        tuple.guaranteedDays === fixture.expected.ranked[index]?.guaranteedDays,
    ) &&
    result?.best?.identity === fixture.expected.bestIdentity &&
    result.best.guaranteedDays === fixture.expected.bestDays &&
    result.complete === true;
  return {
    iterations,
    medianMs,
    peakRssKiB: process.resourceUsage().maxRSS,
    visitedStates: result?.visitedStates ?? 0,
    rankedCount: ranked.length,
    oracleCount: fixture.expected.rankedCount,
    matchesOracle,
  };
}

const isMain =
  process.argv[1] !== undefined &&
  import.meta.url !== undefined &&
  pathToFileURL(process.argv[1]).href === import.meta.url;

if (isMain) {
  const summary = measureSupportOptimizer();
  if (!summary.matchesOracle) throw new Error("Support optimizer benchmark no longer matches the frozen oracle.");
  console.log(JSON.stringify(summary, null, 2));
}
