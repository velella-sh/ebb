import { metric, metricItems } from "../metrics/header.js";
/** Record the release check evidence as a release asset and as an entry in metrics/growth/releases.json. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { growthSnapshot } from "./growth-snapshot.js";

export interface ReleaseEvidence {
  version: string;
  commit: string;
  dataVersion: string;
  tarballSha256: string;
  rules: { total: number; byRegistry: Record<string, number> };
  precision: { baselineDisagreements: number; candidateDisagreements: number } | null;
  scorecard: { score: number; commit: string; date: string; record: string } | null;
  ciLinks: string[];
  recordedAt: string;
}

export function reportFor(evidence: ReleaseEvidence): string {
  return `${JSON.stringify({ kind: "ebb-release-check-report", ...evidence }, null, 2)}\n`;
}

/** Append one entry; the same version recorded twice replaces the earlier entry instead of duplicating it. */
export function withEntry(entries: unknown[], snapshot: object, evidence: ReleaseEvidence): unknown[] {
  const entry = {
    ...snapshot,
    release: {
      version: evidence.version,
      commit: evidence.commit,
      dataVersion: evidence.dataVersion,
      tarballSha256: evidence.tarballSha256,
      rules: evidence.rules.total,
    },
  };
  const rest = entries.filter((e) => (e as { release?: { version?: string } }).release?.version !== evidence.version);
  return [...rest, entry];
}

export function countRules(directory: string): ReleaseEvidence["rules"] {
  const byRegistry: Record<string, number> = {};
  for (const name of readdirSync(directory)
    .filter((n) => n.endsWith(".json"))
    .sort()) {
    const data = JSON.parse(readFileSync(`${directory}/${name}`, "utf8")) as { rules?: unknown[] };
    if (Array.isArray(data.rules)) byRegistry[name.replace(/\.json$/, "")] = data.rules.length;
  }
  return { total: Object.values(byRegistry).reduce((a, b) => a + b, 0), byRegistry };
}

async function main(args: string[]): Promise<void> {
  const [version, tarball, dataVersion, reportOut, tag] = args;
  if (!version || !tarball || !dataVersion || !reportOut || tag !== `v${version}`)
    throw new Error("Usage: record.ts <version> <tarball> <data-version> <report-out> <tag>");
  const server = process.env["GITHUB_SERVER_URL"] ?? "https://github.com";
  const repository = process.env["GITHUB_REPOSITORY"] ?? "velella-sh/ebb";
  const run = process.env["GITHUB_RUN_ID"];
  const record = `metrics/scorecard/after-${version}.json`;
  const scorecard = await readFile(record, "utf8").catch((error: NodeJS.ErrnoException) => {
    if (error.code !== "ENOENT") throw error;
    return null;
  });
  const score = scorecard
    ? (JSON.parse(scorecard) as {
        score: number;
        date: string;
        repo: { commit: string };
        checks: { name: string; score: number }[];
      })
    : null;
  const commit = execFileSync("git", ["rev-parse", `refs/tags/${tag}^{commit}`], { encoding: "utf8" }).trim();
  const safety = JSON.parse(await readFile("metrics/safety/summary.json", "utf8")) as {
    baselineDisagreements: number;
    candidateDisagreements: number;
  };
  const evidence: ReleaseEvidence = {
    version,
    commit,
    dataVersion,
    tarballSha256: createHash("sha256")
      .update(await readFile(tarball))
      .digest("hex"),
    rules: countRules("registry"),
    precision: {
      baselineDisagreements: safety.baselineDisagreements,
      candidateDisagreements: safety.candidateDisagreements,
    },
    scorecard: score ? { score: score.score, commit: score.repo.commit, date: score.date, record } : null,
    ciLinks: [
      ...(run ? [`${server}/${repository}/actions/runs/${run}`] : []),
      `${server}/${repository}/commit/${commit}`,
    ],
    recordedAt: new Date().toISOString(),
  };
  if (version === "0.2.6") {
    const directory = process.env.EBB_VERIFICATION_DIR;
    const dangerousWorkflow = score?.checks.find((c) => c.name === "Dangerous-Workflow")?.score;
    if (!score || score.score < 7 || dangerousWorkflow !== 10) throw Error("Missing passing post-release Scorecard");
    if (!directory) throw Error("Missing release verification artifact");
    const load = (file: string) => JSON.parse(readFileSync(directory + "/" + file + ".json", "utf8"));
    const verification = load("verification");
    const readiness = load("readiness.md");
    const ci = JSON.parse(verification.acceptance.find((r: { key: string }) => r.key === "tests-tidy-6").detail);
    if (!verification.ok || !readiness.ready || readiness.version !== version || ci.mainCI.commit !== commit)
      throw Error("Release verification does not match tag");
    evidence.ciLinks.push(ci.mainCI.run);
    Object.assign(evidence, {
      readiness,
      verification,
      coverage: ci.coverage,
      mainCI: ci.mainCI,
      assets: { software: load(tag), data: load("data-v" + dataVersion) },
      dangerousWorkflow,
    });
  }
  writeFileSync(reportOut, reportFor(evidence));
  const integrations = metricItems(await readFile("metrics/growth/integrations.json", "utf8")) as { status: string }[];
  const snapshot = await growthSnapshot(
    new Date(),
    integrations.filter((i) => i.status === "documented").length,
    (url) => fetch(url, { signal: AbortSignal.timeout(10_000), headers: { "user-agent": "ebb-release-record" } }),
  );
  const history = metricItems(await readFile("metrics/growth/releases.json", "utf8")) as unknown[];
  await writeFile(
    "metrics/growth/releases.json",
    `${JSON.stringify(metric(withEntry(history, snapshot, evidence)), null, 2)}\n`,
  );
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
