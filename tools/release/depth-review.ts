import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { summarize } from "../accuracy/compare.js";
import { metric } from "../metrics/header.js";

const snapshot = "metrics/milestones/0.2.8.json";
const page = "docs/depth-review.md";
const candidate = "6edd7425ad883deaf73f6b44a72577c25398ad94";
const git = (...args: string[]) => execFileSync("git", args, { encoding: "utf8", maxBuffer: 32 * 1024 * 1024 }).trim();
const read = (ref: string, path: string) => git("show", ref + ":" + path);
const data = (path: string) => JSON.parse(read(candidate, "metrics/" + path + ".json"));

function release(version: string) {
  const commit = git("rev-parse", (version.endsWith("candidate") ? candidate : version) + "^{commit}");
  const files = git("ls-tree", "-r", "--name-only", commit, "registry", "metrics/accuracy").split("\n");
  const ids = new Set<string>(),
    purls = new Set<string>();
  let distro = 0,
    helm = 0;
  for (const file of files.filter((f) => /^registry\/(?:shards\/.*\/)?[^/]+\.json$/u.test(f))) {
    const rules = JSON.parse(read(commit, file)).rules ?? [];
    for (const rule of rules) {
      assert(!ids.has(rule.id), rule.id);
      ids.add(rule.id);
      if (rule.id.startsWith("kubernetes.helm-chart.")) helm++;
      if (rule.id.startsWith("distro.")) distro++;
      purls.add(rule.purl);
    }
  }
  const benchmark = files.includes("metrics/accuracy/2026-12-16.json") ? "2026-12-16" : "2026-12";
  const report = JSON.parse(read(commit, "metrics/accuracy/" + benchmark + ".json"));
  const { compared, counts } = summarize(report.rows);
  const growth = data("growth/releases").items.find((i: { npmLatest: string }) => "v" + i.npmLatest === version);
  if (growth?.release) {
    assert.equal(growth.release.commit, commit);
    assert.equal(growth.release.rules.total ?? growth.release.rules, ids.size);
  }
  return {
    version,
    commit,
    rules: ids.size,
    purls: purls.size,
    distro,
    helm,
    benchmark: report.fetchedAt.slice(0, 10),
    agreed: compared - counts.differ,
    compared,
    downloads: growth?.npmWeeklyDownloads ?? null,
  };
}

function collect(asset: string) {
  const releases = ["v0.2.3", "v0.2.4", "v0.2.5", "v0.2.6", "v0.2.7", "v0.2.8 candidate"].map(release);
  const { baseline, rules, structured, sourcedAbsence, unresolved, measuredAt } = data("coverage/successors");
  assert.equal(releases[4]?.commit, baseline.commit);
  const evidence = JSON.parse(readFileSync(asset, "utf8"));
  const checks: { key: string; ok: boolean; detail: string }[] = evidence.acceptance;
  const ci = JSON.parse(checks.find((c) => c.key === "tests-tidy-6")!.detail).mainCI;
  assert.equal(ci.commit, baseline.commit);
  assert(Number.isSafeInteger(ci.node24CheckStepSeconds) && ci.node24CheckStepSeconds > 0);
  assert(checks.every((c) => c.ok === true));
  const numbers = JSON.parse(read(candidate, "docs/_data/numbers.json"));
  assert.equal(releases[4]?.rules, numbers.rules);
  assert.equal(releases[5]?.rules, rules);
  assert.equal(rules, structured + sourcedAbsence + unresolved);
  let sampled = 0,
    confirmed = 0;
  for (const group of data("precision/2026-12-19").groups) {
    assert.equal(group.ids.length, group.size);
    sampled += group.size;
    confirmed += Math.round(group.size * group.precision);
  }
  assert.equal(sampled, numbers.sampled);
  assert.equal(confirmed, numbers.confirmed);
  const { weekEnding, pipelines, automaticFixes, importersOff } = data("pipeline/summary");
  const sum = (field: string) => pipelines.reduce((n: number, p: Record<string, number>) => n + p[field]!, 0);
  const canary = read(candidate, "metrics/precision/false-positive-hunt.md")
    .split("\n")
    .filter((l) => /^\| (npm 0.2.7|Candidate) /u.test(l));
  assert.equal(canary.length, 2);
  return {
    ...metric({ measuredAt, commit: candidate }),
    releases,
    checks: checks.length,
    seconds: ci.node24CheckStepSeconds,
    structured,
    previous: baseline.structured,
    sourcedAbsence,
    unresolved,
    sampled,
    confirmed,
    canary,
    weekEnding,
    runs: sum("runs"),
    reruns: sum("reruns"),
    automaticFixes,
    disabled: importersOff.length,
  };
}

export function render(review: ReturnType<typeof collect>) {
  const base = "https://github.com/velella-sh/ebb";
  const metrics = base + "/blob/" + candidate + "/metrics";
  return `---
title: Depth-first roadmap review
description: Rule coverage, date agreement and maintenance evidence from Ebb 0.2.3 through the 0.2.8 candidate.
layout: doc
permalink: /depth-review/
---

The [candidate](${base}/commit/${candidate}) adds structured successors to a net ${review.structured - review.previous} more rules than v0.2.7 with the same rule count. The installed reader also avoided two false alarms on Maven boundary cases. These improvements support work on existing coverage. The measurements cannot establish how much maintainer time that work saved.

All ${review.checks} acceptance checks passed in the [v0.2.7 candidate asset](${base}/releases/download/v0.2.7/candidate-v0.2.7.json). The Node 24 check on the tagged commit took ${review.seconds} seconds. This measures a single CI step. The [v0.2.7 verification issue](${base}/issues/2446) tracks publication checks separately.

## Release evidence

| Source | Rules | Distinct purls | Distribution | Helm | Benchmark date | Dates agreed / compared | Weekly npm downloads |
| --- | ---: | ---: | ---: | ---: | --- | ---: | ---: |
${review.releases.map((r) => `| [${r.version}](${base}/tree/${r.commit}/registry) | ${r.rules} | ${r.purls} | ${r.distro} | ${r.helm} | ${r.benchmark} | ${r.agreed}/${r.compared} | ${r.downloads ?? "Unavailable"} |`).join("\n")}

Counts include registry shards and use exact package URL strings. [Distribution packages](${base}/issues/2066) and [Helm charts](${base}/issues/2067) were approved exceptions to the v0.2.4 depth-first policy. Helm rules were already present at the start. Distribution rules first appear in this series at v0.2.5. The [growth snapshots](${metrics}/growth/releases.json) measure package downloads across versions while each release was latest. Their seven-day windows overlap.

The [date benchmark](accuracy.md) compares aligned dates, including agreement at coarser precision. Repeated dates reuse a measurement. The comparison set changed, so the ratios cannot establish a trend in overall accuracy. The [precision sample](${metrics}/precision/2026-12-19.json) records ${review.confirmed} confirmations across ${review.sampled} sampled entries. There is no independent sample for every release.

## Maintenance and automation

On 2026-12-19, [successor evidence](${metrics}/coverage/successors.json) showed ${review.previous} structured successors at v0.2.7 and ${review.structured} in the candidate. Another ${review.sourcedAbsence} rules have evidence of absence and ${review.unresolved} remain unresolved. The unresolved count measures outstanding review work. Maintainer hours and monetary costs are unavailable.

The [weekly pipeline summary](${metrics}/pipeline/summary.json) ending ${review.weekEnding} reports ${review.runs} runs, ${review.reruns} reruns, ${review.automaticFixes} automatic repairs and ${review.disabled} disabled importer. Per-release automation costs are unavailable.

## Installed reader

| Package | False positives / expected negatives | Intended warnings retained |
| --- | --- | --- |
${review.canary.join("\n")}

The [targeted canary](${metrics}/precision/false-positive-hunt.md) tests specific boundaries. It cannot estimate production prevalence. The candidate represents a development snapshot before release verification.

## Reproduce

After \`npm run build\`, run \`node dist/tools/release/depth-review.js\` to render the page from the [recorded totals](${base}/blob/main/${snapshot}). To rebuild the totals from a full checkout with tags, download the v0.2.7 candidate asset linked above and append \`--replay candidate-v0.2.7.json\` to the command.
`;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  if (process.argv.includes("--replay"))
    writeFileSync(snapshot, JSON.stringify(collect(process.argv[3] ?? "candidate-v0.2.7.json"), null, 2) + "\n");
  writeFileSync(page, render(JSON.parse(readFileSync(snapshot, "utf8"))));
}
