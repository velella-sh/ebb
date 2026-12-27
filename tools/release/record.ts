import { comparison } from "../precision/page.js";
import { history as audits } from "../precision/report.js";
import { metric, metricItems } from "../metrics/header.js";
/** Record the release check evidence as a release asset and as an entry in metrics/growth/releases.json. */
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { mkdtempSync, rmSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { coveragePath } from "./product-coverage.js";
import { growthSnapshot } from "./growth-snapshot.js";
import { checkEvidence, newerThan } from "./ready.js";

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

// Owner decisions: these shipped without the post-release evidence and cannot produce it after the fact.
const withoutEvidence = ["0.3.1", "0.3.2"];

export function reportFor(evidence: ReleaseEvidence): string {
  return `${JSON.stringify({ kind: "ebb-release-check-report", ...evidence }, null, 2)}\n`;
}

/** Append one entry; the same version recorded twice replaces the earlier entry instead of duplicating it. */
export function withEntry(entries: unknown[], snapshot: object, evidence: ReleaseEvidence): unknown[] {
  const entry = {
    ...snapshot,
    release: {
      ...(newerThan(evidence.version, "0.2.6") && !withoutEvidence.includes(evidence.version) ? evidence : {}),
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

// Verification can run after main has gained or lost rules since the tag.
export function packedRuleCounts(tarball: string): ReleaseEvidence["rules"] {
  const directory = mkdtempSync(join(tmpdir(), "ebb-release-count-"));
  try {
    execFileSync("tar", ["-xzf", tarball, "-C", directory, "package/registry"]);
    const counts = countRules(join(directory, "package/registry"));
    if (!counts.total) throw Error("No rules in the release archive");
    return counts;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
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
    rules: packedRuleCounts(tarball),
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
  if (newerThan(version, "0.2.5") && !withoutEvidence.includes(version)) {
    const directory = process.env.EBB_VERIFICATION_DIR;
    const dangerousWorkflow = score?.checks.find((c) => c.name === "Dangerous-Workflow")?.score;
    // The public Scorecard may not have rerun since publication; a snapshot that exists must pass.
    if (score && (score.score < 7 || dangerousWorkflow !== 10)) throw Error("Failing post-release Scorecard");
    if (!directory) throw Error("Missing release verification artifact");
    const load = (file: string) => JSON.parse(readFileSync(directory + "/" + file + ".json", "utf8"));
    const verification = load("verification");
    const readiness = load("readiness.md");
    // 0.3.0 does not run this key in its acceptance list, so read the same CI evidence for the tagged commit.
    const tidy = verification.acceptance.find((r: { key: string }) => r.key === "tests-tidy-6");
    const ci = JSON.parse(tidy?.detail ?? checkEvidence("tests-tidy-6", repository, commit));
    if (!verification.ok || !readiness.ready || readiness.version !== version || ci.mainCI.commit !== commit)
      throw Error("Release verification does not match tag");
    if (newerThan(version, "0.2.6")) {
      const candidate = load("candidate");
      const readers = load("readers");
      for (const report of [candidate, { ...verification, readers }]) {
        for (const row of readiness.epics) {
          if (
            row.status === "usable" &&
            !report.acceptance.some(
              (result: { key: string; ok: boolean }) => result.key === row.key && result.ok === true,
            )
          )
            throw Error("Missing acceptance result for " + row.key);
        }
        if (version === "0.2.10" || newerThan(version, "0.3.1")) {
          for (const key of ["static-api", "pages/ai-models", "pages/readiness", "pages/images", "pages/versions"]) {
            if (!report.acceptance.some((r: { key: string; ok: boolean }) => r.key === key && r.ok))
              throw Error("Missing acceptance result for " + key);
          }
        }
        if (version === "0.2.9") {
          for (const key of [
            "contracts-and-mcp",
            "product-coverage",
            "static-api",
            "rules/github-actions-archived-actions-rs-cargo",
            "rules/php-package-doctrine-cache-abandoned",
          ]) {
            if (!report.acceptance.some((r: { key: string; ok: boolean }) => r.key === key && r.ok))
              throw Error("Missing acceptance result for " + key);
          }
          const cpe = JSON.parse(readFileSync("conformance/cpe/vectors.json", "utf8")).length;
          if (!cpe || ["typescript", "go", "python"].some((name) => report.readers.cpe?.[name] !== cpe))
            throw Error("Incomplete reader results for cpe");
        }
        for (const name of ["typescript", "patchedGo", "patchedPython"]) {
          const reader = report.readers[name];
          if (!(reader.pass > 0) || reader.fail !== 0) throw Error("Missing passing reader " + name);
        }
      }
      if (version !== "0.2.7" && version !== "0.3.0") {
        if (candidate.tarballSha256 !== evidence.tarballSha256)
          throw Error("Candidate archive differs from the release");
        if (candidate.dataTag !== "data-v" + dataVersion || !ci.site)
          throw Error("Missing matching data release or site deployment");
        evidence.ciLinks.push(ci.site);
      }
      if (["0.2.8", "0.2.9", "0.2.10"].includes(version)) {
        const reports = await audits();
        if (!reports[0]?.baseline) throw Error("Missing 0.2.7 precision comparison");

        Object.assign(evidence, {
          precisionByImporter: comparison(reports),
          precisionDate: reports.at(-1)!.date,
        });
        if (version === "0.2.10") {
          const pageCounts: Record<string, number> = {};
          for (const type of ["ai-models", "readiness", "images", "versions"]) {
            const row = candidate.acceptance.find(
              (r: { key: string; ok: boolean }) => r.key === `pages/${type}` && r.ok,
            );
            pageCounts[type] = row ? JSON.parse(row.detail).count : 0;
            if (!(pageCounts[type]! > 0)) throw Error("Missing public pages of type " + type);
          }
          Object.assign(evidence, { pageCounts });
        } else if (version === "0.2.9") {
          const bytes = readFileSync(coveragePath);
          const { catalog, baseline, candidate: after, baselineSha256 } = JSON.parse(bytes.toString());
          Object.assign(evidence, {
            productCoverage: {
              url: server + "/" + repository + "/blob/" + commit + "/" + coveragePath,
              sha256: createHash("sha256").update(bytes).digest("hex"),
              catalog: {
                url: catalog.url,
                generatedAt: catalog.generatedAt,
                sha256: catalog.sha256,
                products: catalog.products,
              },
              baselineSha256,
              baseline: {
                version: baseline.version,
                lifecycle: baseline.lifecycle,
                historyOnly: baseline.historyOnly,
                byCategory: baseline.byCategory,
              },
              candidate: {
                version: after.version,
                lifecycle: after.lifecycle,
                historyOnly: after.historyOnly,
                byCategory: after.byCategory,
              },
            },
          });
        } else {
          const deadlines = JSON.parse(readFileSync("metrics/deadlines/precision.json", "utf8"));
          const review = JSON.parse(readFileSync("metrics/milestones/0.2.8.json", "utf8"));
          Object.assign(evidence, {
            deadlines: { baseline: deadlines.baseline.totals, candidate: deadlines.candidate.totals },
            canary: review.canary,
            decision: `${server}/${repository}/blob/${commit}/DECISIONS.md#depth-first-roadmap-review`,
            review: "https://velella.sh/ebb/depth-review/",
          });
        }
      } else if (version === "0.2.7" || version === "0.3.0") {
        const audit = JSON.parse(readFileSync("metrics/precision/2026-12-19.json", "utf8"));
        const precisionByImporter = audit.groups.map(
          ({
            importer,
            size,
            precision,
            interval,
          }: {
            importer: string;
            size: number;
            precision: number;
            interval: number[];
          }) => ({ importer, size, precision, interval }),
        );
        Object.assign(evidence, { precisionByImporter, precisionDate: audit.date });
      }
      evidence.ciLinks.push(candidate.run);
      Object.assign(evidence, { candidate, readers });
    }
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
