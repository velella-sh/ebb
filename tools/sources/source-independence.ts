import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { pathToFileURL } from "node:url";

import { isOfficialSource } from "../../src/confidence.js";
import { isIsoDate, type RegistryV2 } from "../../src/registry.js";
import { defaultRuleFiles } from "../../src/rule-lint.js";

// An independent source is a distinct official document that states the rule's claim.
// Query strings, fragments and trailing slashes don't identify separate documents.
// The npm package page and its registry response expose the same deprecation flag.
// Packagist's package page and its Composer metadata likewise expose the same abandoned flag.
// PyPI's project page and Simple endpoint likewise expose the same project status.
// GitHub's blob and raw views of the same ref/path are one document. For other cases,
// reviewers must check the actual claim: a guide that only quotes or links its source
// contributes no new evidence, even when the URLs differ. Specs that only define
// the status flag are explanatory documents. They cannot corroborate a project’s status.
const AGGREGATORS = ["endoflife.date", "wikipedia.org", "repology.org", "wikidata.org"];
const FLAG_DOCUMENTATION = new Set([
  "https://go.dev/ref/mod",
  "https://learn.microsoft.com/nuget/nuget-org/deprecate-packages",
  "https://learn.microsoft.com/en-us/nuget/nuget-org/deprecate-packages",
  "https://packaging.python.org/specifications/project-status-markers",
  "https://packaging.python.org/en/latest/specifications/project-status-markers",
  "https://packaging.python.org/specifications/file-yanking",
  "https://packaging.python.org/en/latest/specifications/file-yanking",
  "https://doc.rust-lang.org/cargo/commands/cargo-yank.html",
]);

function citationUrl(value: unknown): URL | undefined {
  if (typeof value !== "string") return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password ? url : undefined;
  } catch {
    return undefined;
  }
}

function isAggregator(url: URL): boolean {
  return AGGREGATORS.some((domain) => url.hostname === domain || url.hostname.endsWith(`.${domain}`));
}

function documentKey(url: URL): string {
  const path = url.pathname.replace(/\/+$/u, "");
  const host = url.hostname;
  if (host === "www.npmjs.com" || host === "registry.npmjs.org") {
    const packagePath = host === "www.npmjs.com" ? /^\/package\/(.+)$/u.exec(path)?.[1] : path.slice(1);
    if (packagePath) {
      // URL leaves malformed escapes intact. Keep such a URL visible as its own document.
      try {
        const name = /^(@[^/]+\/[^/]+|[^/@][^/]*)/u.exec(decodeURIComponent(packagePath))?.[1];
        if (name) return `npm:${name}`;
      } catch {
        return `${url.origin}${path}`;
      }
    }
  }
  if (host === "packagist.org" || host === "repo.packagist.org") {
    const name =
      host === "packagist.org"
        ? /^\/packages\/([^/]+\/[^/]+)$/u.exec(path)?.[1]
        : /^\/p2?\/([^/]+\/[^/]+?)(?:~dev)?\.json$/u.exec(path)?.[1];
    if (name) return `packagist:${name.toLowerCase()}`;
  }
  if (host === "pypi.org") {
    const project = /^\/(?:project|simple)\/([^/]+)/u.exec(path)?.[1];
    if (project) return `pypi:${project.toLowerCase().replace(/[-_.]+/gu, "-")}`;
  }
  if (host === "github.com") {
    const blob = /^(\/[^/]+\/[^/]+)\/blob(\/.+)$/u.exec(path);
    if (blob) return `https://raw.githubusercontent.com${blob[1]}${blob[2]}`;
  }
  return `${url.origin}${path}`;
}

function officialDocumentKey(url: URL): string | undefined {
  if (!isOfficialSource(url.href)) return undefined;
  const document = documentKey(url);
  return FLAG_DOCUMENTATION.has(document) ? undefined : document;
}

/** Identity of an official document that can independently support a rule. */
export function officialDocument(value: unknown): string | undefined {
  const url = citationUrl(value);
  return url ? officialDocumentKey(url) : undefined;
}

export function evidenceCoverage(sources: unknown): { independent: number; citesAggregator: boolean } {
  const documents = new Set<string>();
  let citesAggregator = false;
  if (Array.isArray(sources)) {
    for (const source of sources) {
      const value = typeof source === "object" && source !== null && "url" in source ? source.url : undefined;
      const url = citationUrl(value);
      if (!url) continue;
      if (isAggregator(url)) citesAggregator = true;
      const document = officialDocumentKey(url);
      if (document !== undefined) documents.add(document);
    }
  }
  return { independent: documents.size, citesAggregator };
}

const reasons = ["sole-publisher", "second-source-unavailable"] as const;
type Reason = (typeof reasons)[number];

export function singleSourceReason(value: unknown): Reason | undefined {
  if (
    typeof value !== "object" ||
    value === null ||
    !("reason" in value) ||
    !("note" in value) ||
    Object.keys(value).length !== 2 ||
    typeof value.note !== "string" ||
    !value.note.trim()
  ) {
    return undefined;
  }
  return reasons.find((reason) => reason === value.reason);
}

export async function sourceIndependence(root: string, checkedAt: string) {
  if (!isIsoDate(checkedAt)) throw new Error("Provide the review day as YYYY-MM-DD.");
  const registries = [];
  for (const file of await defaultRuleFiles(root)) {
    const document = JSON.parse(await readFile(file, "utf8")) as Pick<RegistryV2, "rules">;
    const counts = {
      rules: document.rules.length,
      oneIndependent: 0,
      twoOrMoreIndependent: 0,
      noIndependent: 0,
      citesAggregator: 0,
      singleSourceReasons: { "sole-publisher": 0, "second-source-unavailable": 0 },
    };
    for (const rule of document.rules) {
      const { independent, citesAggregator } = evidenceCoverage(rule.sources);
      if (independent === 0) counts.noIndependent++;
      if (independent === 1) counts.oneIndependent++;
      if (independent >= 2) counts.twoOrMoreIndependent++;
      if (citesAggregator) counts.citesAggregator++;
      const reason = singleSourceReason(rule.singleSource);
      if (reason) counts.singleSourceReasons[reason]++;
    }
    registries.push({ file: basename(file), ...counts });
  }
  const totals = {
    rules: 0,
    oneIndependent: 0,
    twoOrMoreIndependent: 0,
    noIndependent: 0,
    citesAggregator: 0,
    singleSourceReasons: { "sole-publisher": 0, "second-source-unavailable": 0 },
  };
  for (const counts of registries) {
    totals.rules += counts.rules;
    totals.oneIndependent += counts.oneIndependent;
    totals.twoOrMoreIndependent += counts.twoOrMoreIndependent;
    totals.noIndependent += counts.noIndependent;
    totals.citesAggregator += counts.citesAggregator;
    for (const reason of reasons) totals.singleSourceReasons[reason] += counts.singleSourceReasons[reason];
  }
  return { checkedAt, totals, registries };
}

type SourceReport = Awaited<ReturnType<typeof sourceIndependence>>;

export function renderSourceCoverage(baseline: SourceReport, after?: SourceReport): string {
  const columns = after ? [baseline, after] : [baseline];
  const row = (label: string, value: (report: SourceReport) => number) =>
    `| ${label} | ${columns.map(value).join(" | ")} |`;
  return [
    `| Coverage | Baseline (${baseline.checkedAt})${after ? ` | After (${after.checkedAt})` : ""} |`,
    `| --- | ${columns.map(() => "---:").join(" | ")} |`,
    row("Rules", (report) => report.totals.rules),
    row("One independent source", (report) => report.totals.oneIndependent),
    row("Two or more independent sources", (report) => report.totals.twoOrMoreIndependent),
    row("No independent source", (report) => report.totals.noIndependent),
    row("Cite an aggregator", (report) => report.totals.citesAggregator),
    row("Sole publisher recorded", (report) => report.totals.singleSourceReasons["sole-publisher"]),
    row("Second source unavailable", (report) => report.totals.singleSourceReasons["second-source-unavailable"]),
  ].join("\n");
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const [checkedAt = "", root = process.cwd()] = process.argv.slice(2);
  sourceIndependence(root, checkedAt)
    .then((report) => process.stdout.write(`${JSON.stringify(report, null, 2)}\n`))
    .catch((error: unknown) => {
      process.stderr.write(`${String(error)}\n`);
      process.exitCode = 1;
    });
}
