/** Run every usable acceptance key against the release candidate and stop on the first failure. */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import type { ReadinessReport } from "./ready.js";

export interface KeyDefinition {
  key: string;
  epic: number;
  run?: string[];
}

export interface KeyResult {
  key: string;
  ok: boolean;
  detail: string;
}

export type Runner = (argv: string[], env: Record<string, string>) => { status: number | null; output: string };

function sha256(path: string): string {
  return createHash("sha256").update(readFileSync(path)).digest("hex");
}

/** Keys the report lists as usable must all run; a usable key without a command is a failure, not a skip. */
export function runKeys(
  report: Pick<ReadinessReport, "epics">,
  definitions: KeyDefinition[],
  env: Record<string, string>,
  runner: Runner,
): KeyResult[] {
  const byKey = new Map(definitions.map((d) => [d.key, d]));
  const results: KeyResult[] = [];
  for (const row of report.epics.filter((e) => e.status === "usable")) {
    const run = byKey.get(row.key)?.run;
    if (!run?.length) {
      results.push({ key: row.key, ok: false, detail: "Listed as usable but has no command." });
      break;
    }
    const outcome = runner(
      run.map((arg) => (arg === "$TARBALL" ? env.EBB_TEST_TARBALL! : arg)),
      env,
    );
    const ok = outcome.status === 0;
    results.push({
      key: row.key,
      ok,
      detail: ok
        ? row.key === "tests-tidy-6"
          ? outcome.output.trim()
          : "passed"
        : `exit ${outcome.status}: ${outcome.output.slice(-400)}`,
    });
    if (!ok) break;
  }
  return results;
}

export function compareHash(candidate: string, published: string): KeyResult {
  const ok = candidate === published;
  return {
    key: "tarball-hash",
    ok,
    detail: ok ? `sha256 ${candidate}` : `candidate ${candidate} differs from published ${published}`,
  };
}

const spawnRunner: Runner = (argv, env) => {
  const [command, ...args] = argv;
  const result = spawnSync(command ?? "", args, {
    env: { ...process.env, ...env },
    encoding: "utf8",
    maxBuffer: 8 * 1024 * 1024,
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
};

function main(args: string[]): void {
  const [reportFile, tarball, out, publishedSha] = args;
  if (!reportFile || !tarball || !out)
    throw new Error("Usage: accept.ts <readiness.json> <tarball> <results.json> [published-sha256]");
  const report = JSON.parse(readFileSync(reportFile, "utf8")) as ReadinessReport;
  const { keys } = JSON.parse(readFileSync("tools/release/acceptance.json", "utf8")) as { keys: KeyDefinition[] };
  const results = runKeys(report, keys, { EBB_TEST_TARBALL: tarball }, spawnRunner);
  if (report.version === "0.2.9" && results.every((r) => r.ok)) {
    const coverage = spawnRunner(["node", "dist/tools/release/product-coverage.js", tarball], {});
    results.push({ key: "product-coverage", ok: coverage.status === 0, detail: coverage.output.trim() });
    const contracts = spawnRunner(
      ["node", "--test", "dist/tests/contracts/*.test.js", "dist/tests/mcp/packed.test.js"],
      { EBB_TEST_TARBALL: tarball },
    );
    results.push({
      key: "contracts-and-mcp",
      ok: contracts.status === 0,
      detail: contracts.status === 0 ? "passed" : contracts.output.slice(-600),
    });
  }
  if ((report.version === "0.2.8" || report.version === "0.2.9") && results.every((r) => r.ok)) {
    const api = spawnRunner(["node", "dist/tools/static-api/smoke.js"], {});
    results.push({ key: "static-api", ok: api.status === 0, detail: api.output.trim() });
    const pages: [string, string[]][] =
      report.version === "0.2.9"
        ? [
            [
              "rules/github-actions-archived-actions-rs-cargo",
              [
                "Source repository archived",
                "Publication inactivity (low confidence",
                "https://api.github.com/repos/actions-rs/cargo/releases",
              ],
            ],
            [
              "rules/php-package-doctrine-cache-abandoned",
              ["Registry declares the package abandoned", "https://packagist.org/packages/doctrine/cache.json"],
            ],
          ]
        : [
            ["migrations", ["pkg:npm/inflight@1.0.6", "pkg:npm/uuid@8.3.2"]],
            [
              "depth-review",
              [
                "metrics/coverage/successors.json",
                "metrics/precision/false-positive-hunt.md",
                "metrics/milestones/0.2.8.json",
              ],
            ],
          ];
    for (const [page, expected] of pages) {
      const url = "https://velella.sh/ebb/" + page + "/";
      const response = spawnRunner(["curl", "-fsSL", "--retry", "3", url], {});
      const ok = response.status === 0 && expected.every((text) => response.output.includes(text));
      results.push({ key: page, ok, detail: url });
    }
  }
  if (publishedSha) results.push(compareHash(sha256(tarball), publishedSha));
  writeFileSync(out, `${JSON.stringify(results, null, 2)}\n`);
  const failed = results.filter((r) => !r.ok);
  for (const r of failed) console.error(`${r.key}: ${r.detail}`);
  if (failed.length) process.exitCode = 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) main(process.argv.slice(2));
