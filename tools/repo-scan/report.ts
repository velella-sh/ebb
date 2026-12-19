import { createHash } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

import type { CheckAllResult } from "../../src/check-all.js";
import type { RepositoryPin } from "./select.js";

interface Component {
  purl: string;
  version?: string;
  locations: string[];
}

export interface ScanRow {
  pin: RepositoryPin;
  sbomSha256: string;
  exitCode: number;
  components: Component[];
  ebb: CheckAllResult;
}
/** Only accept rows for commits selected from the public GitHub search snapshot. */
export function* publicComponents(
  rows: ScanRow[],
  pins: RepositoryPin[],
  listings: { full_name: string; private: boolean }[],
) {
  const allowed = new Set(listings.filter((row) => row.private === false).map((row) => row.full_name));
  const commits = new Map(pins.map((pin) => [pin.repository, pin.sha]));
  for (const { pin, components } of rows) {
    if (!allowed.has(pin.repository) || !pin.sha || commits.get(pin.repository) !== pin.sha) continue;
    for (const { purl } of components) yield { purl, source: pin.repository };
  }
}

interface Finding {
  id: string;
  repository: string;
  manifest: RepositoryPin["manifestType"];
  commit: string;
  purl: string;
  version: string;
  locations: string[];
  rule: string;
  sources: string[];
}

const classifications = ["correct", "wrong-version", "dev-only", "unused"] as const;
type Classification = (typeof classifications)[number];
export type Review = { id: string; classification: Classification; evidence: string };

export function summarize(rows: ScanRow[], seed: string, sampleSize = 30) {
  const groups = new Map<string, { manifest: string; repositories: number; components: number; affected: number }>();
  const findings: Finding[] = [];
  for (const row of rows) {
    const { pin, components, ebb } = row;
    if (components.length !== ebb.results.length || ebb.summary.total !== components.length) {
      throw new Error(`The SBOM and CLI result counts differ for ${pin.repository}`);
    }
    const group = groups.get(pin.manifestType) ?? {
      manifest: pin.manifestType,
      repositories: 0,
      components: 0,
      affected: 0,
    };
    groups.set(pin.manifestType, group);
    group.repositories++;
    group.components += components.length;
    const before = findings.length;
    for (const [index, result] of ebb.results.entries()) {
      if (result.status === "error") continue;
      for (const match of result.matches) {
        if (match.event !== "deprecated" && match.event !== "end-of-life") continue;
        const component = components[index]!;
        findings.push({
          id: `${pin.repository}:${index}:${match.ruleId}`,
          repository: pin.repository,
          manifest: pin.manifestType,
          commit: pin.sha,
          purl: component.purl,
          version: result.version,
          locations: component.locations,
          rule: match.ruleId,
          sources: match.sources.map((source) => source.url),
        });
      }
    }
    if (findings.length > before) group.affected++;
  }

  const frequency = new Map<string, { manifest: string; rule: string; sources: string[]; count: number }>();
  for (const finding of findings) {
    const key = `${finding.manifest}:${finding.rule}`;
    const previous = frequency.get(key);
    if (previous) previous.count++;
    else frequency.set(key, { manifest: finding.manifest, rule: finding.rule, sources: finding.sources, count: 1 });
  }
  const score = (value: string) => createHash("sha256").update(seed).update("\0").update(value).digest("hex");
  const sample = findings
    .map((finding) => ({ finding, score: score(finding.id) }))
    .sort((a, b) => a.score.localeCompare(b.score) || a.finding.id.localeCompare(b.finding.id))
    .slice(0, sampleSize)
    .map(({ finding }) => finding);
  return {
    groups: [...groups.values()].sort((a, b) => a.manifest.localeCompare(b.manifest)),
    frequency: [...groups.keys()].sort().flatMap((manifest) =>
      [...frequency.values()]
        .filter((entry) => entry.manifest === manifest)
        .sort((a, b) => b.count - a.count || a.rule.localeCompare(b.rule))
        .slice(0, 10),
    ),
    findings: findings.length,
    seed,
    sample,
  };
}

function audit(sample: Finding[], reviews: Review[]) {
  if (new Set(reviews.map(({ id }) => id)).size !== sample.length || reviews.length !== sample.length) {
    throw new Error("Provide exactly one review per sampled finding");
  }
  const counts = { correct: 0, "wrong-version": 0, "dev-only": 0, unused: 0 };
  for (const finding of sample) {
    const review = reviews.find(({ id }) => id === finding.id);
    const prefix = `https://github.com/${finding.repository}/blob/${finding.commit}/`;
    if (!review || !classifications.includes(review.classification) || !review.evidence.startsWith(prefix)) {
      throw new Error(`A classification with pinned lockfile or manifest evidence is missing for ${finding.id}`);
    }
    counts[review.classification]++;
  }
  return counts;
}

function sourceLinks(sources: string[]): string {
  return sources
    .filter((source) => /^https?:\/\/[^\s<>|]+$/u.test(source))
    .map((source, i) => `[Source ${i + 1}](<${source}>)`)
    .join(", ");
}

export function renderReport(
  summary: ReturnType<typeof summarize>,
  reviews: Review[],
  report: { asOf: string; syftVersion: string; ebbVersion: string; dataVersion: string; rawLink: string },
): string {
  if (summary.sample.length !== 30) throw new Error("Publishing requires a sample of 30 findings");
  const counts = audit(summary.sample, reviews);
  const rate = (((summary.sample.length - counts.correct) / summary.sample.length) * 100).toFixed(1);
  return [
    "---",
    "title: Repository lifecycle scan",
    "description: Lifecycle evidence from the source manifests of selected public repositories.",
    "layout: doc",
    "permalink: /repo-scan-report/",
    "---",
    "",
    `This report used source commits selected by GitHub stars and scanned on ${report.asOf}.`,
    `Syft ${report.syftVersion} generated CycloneDX inventories. Ebb ${report.ebbVersion} checked them offline against signed data ${report.dataVersion}.`,
    `The [signed raw data](${report.rawLink}) includes the pins, inventories' SHA-256 digests, CLI outputs and sample evidence.`,
    "The [scan scripts](https://github.com/velella-sh/ebb/tree/main/tools/repo-scan) reproduce the run.",
    "",
    "## Coverage by manifest type",
    "",
    "| Manifest type | Repositories | Components | Repositories with an end-of-life or deprecated component |",
    "| --- | ---: | ---: | ---: |",
    ...summary.groups.map(
      (group) => `| ${group.manifest} | ${group.repositories} | ${group.components} | ${group.affected} |`,
    ),
    "",
    "## Most frequent findings",
    "",
    "| Manifest type | Rule | Findings | Evidence |",
    "| --- | --- | ---: | --- |",
    ...summary.frequency.map((row) => {
      if (!/^[\w.-]+$/u.test(row.rule)) throw new Error("Unexpected rule ID in scan");
      return `| ${row.manifest} | \`${row.rule}\` | ${row.count} | ${sourceLinks(row.sources)} |`;
    }),
    "",
    "## Limits",
    "",
    "A source inventory differs from the packages and versions in a deployed application. The JavaScript catalog includes both production and development dependencies. Unversioned packages and unresolved manifest entries can be missed.",
    `The audit sampled 30 findings using SHA-256 order with seed \`${summary.seed}\`. It found ${counts.correct} correct, ${counts["wrong-version"]} wrong-version, ${counts["dev-only"]} development-only, and ${counts.unused} unused findings. The share outside the confirmed production findings was ${rate}%.`,
    "The tables retain every original finding, including the ones audited in the sample.",
    "",
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [results, lock, output, asOf, reviewsPath] = process.argv.slice(2);
  if (!results || !lock || !output || !asOf || !/^\d{4}-\d{2}-\d{2}$/u.test(asOf)) {
    throw new Error("Usage: report.js <results.jsonl> <syft.lock.json> <output> <scan day> [verified reviews.json]");
  }
  const rows = readFileSync(results, "utf8")
    .trim()
    .split("\n")
    .map((row) => JSON.parse(row) as ScanRow);
  const summary = summarize(rows, `ebb-repo-scan-${asOf}`);
  mkdirSync(output, { recursive: true });
  const { sample, ...aggregate } = summary;
  writeFileSync(join(output, "summary.json"), `${JSON.stringify(aggregate, null, 2)}\n`);
  writeFileSync(join(output, "sample.json"), `${JSON.stringify(sample, null, 2)}\n`);
  if (reviewsPath) {
    const pins = JSON.parse(readFileSync(lock, "utf8"));
    const reviews = JSON.parse(readFileSync(reviewsPath, "utf8")) as Review[];
    const rawLink = `https://github.com/velella-sh/ebb/releases/tag/repo-scan-${asOf}`;
    const page = renderReport(summary, reviews, { ...pins, asOf, rawLink });
    writeFileSync(join(output, "repo-scan-report.md"), page);
  }
}
