import { readFile, writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { checkCounts, history, type Report } from "./report.js";
import { tables } from "./verify-vendor.js";

import { precisionGate } from "../safety/precision-gate.js";
import { precisionSwitch } from "./route.js";

const reasons: Record<string, string> = {
  "aws-rds": "Support deadline",
  "vendor-rds-postgres": "Support deadline",
  "managed-aws-database": "Support deadline",
  "managed-google-kubernetes": "Support deadline",
  "php-2": "Abandonment or replacement",
  "go-2": "Module replacement or retraction",
  "npm-deprecated": "Version flag, event or replacement",
  "pypi-inactive": "Project status or version range",
};

export function comparison(reports: Report[]) {
  const latest = reports.at(-1)!;
  const baseline = reports[0]?.baseline;
  return latest.groups.map((g) => {
    const before = baseline?.groups.find((b) => b.importer === g.importer);
    const gate = precisionGate(reports, g.importer);
    const pause = gate && precisionSwitch(reports, g.importer);
    return {
      importer: g.importer,
      size: g.size,
      precision: g.precision,
      interval: g.interval,
      disagreements: g.disagreements.length,
      unverified: g.unverified.length,
      baseline: before && {
        size: before.size,
        precision: before.precision,
        disagreements: before.disagreements.length,
        unverified: before.unverified.length,
      },
      reason: g.disagreements.length ? (reasons[g.importer] ?? "Claim differs") : "—",
      threshold: gate?.threshold,
      gate: !gate ? "—" : gate.paused ? "Hold" : "Pass",
      pause: pause?.reason ?? "—",
    };
  });
}

const pct = (n: number) => (100 * n).toFixed(1) + "%";
const share = (ratio: number | null, part: number, whole: number) =>
  ratio === null ? "—" : `${pct(ratio)} (${part}/${whole})`;

/** The two headline numbers, each linked to its definition. */
export function summary(report: Report, page = "") {
  const t = checkCounts(report.groups);
  return `Audit ${report.date}: [coverage](${page}#coverage) ${share(t.coverage, t.checked, t.sampled)} of sampled rules could be checked · [correctness](${page}#correctness) ${share(t.correctness, t.confirmed, t.checked)} of checked rules were right.`;
}

function rows(reports: Report[]) {
  const groups = reports.at(-1)!.groups;
  return comparison(reports).map((g, i) => {
    const t = checkCounts([groups[i]!]);
    return [
      g.importer,
      String(g.size),
      share(t.coverage, t.checked, t.sampled),
      share(t.correctness, t.confirmed, t.checked),
      g.size ? pct(g.precision) : "—",
      !g.size ? "—" : g.interval.map(pct).join(" to "),
      String(g.disagreements),
      String(g.unverified),
      g.baseline ? String(g.baseline.size) : "—",
      g.baseline ? pct(g.baseline.precision) : "—",
      g.threshold ? pct(g.threshold) : "—",
      g.gate,
      g.pause,
      g.reason,
    ];
  });
}
export function render(report: Report, reports = [report]) {
  return [
    "<!-- precision:start -->",
    "",
    "## Weekly precision",
    "",
    "Audit date " +
      report.date +
      " · [Download the sample and results](https://github.com/velella-sh/ebb/blob/main/metrics/precision/" +
      (report.baseline ? "recheck-0.2.7" : report.date) +
      ".json)",
    "",
    summary(report),
    "",
    "### Coverage",
    "",
    "Coverage is checked rules divided by sampled rules. A rule is checked when an independent reading confirms or disagrees with it, so checked = confirmed + disagreed. The rest are unverified.",
    "",
    "### Correctness",
    "",
    "Correctness is confirmed rules divided by checked rules. It shows — when nothing was checked.",
    "",
    "### Sampling and gates",
    "",
    "Precision counts independent confirmations divided by all sampled rules. Unverified rules remain in the denominator. It drives the floor and gate below. We use a weekly seed to sample up to 97 entries per importer, targeting ±10 percentage points at 95% confidence. Smaller groups use every rule. Intervals use the Wilson method. After a verifier changes, a maintainer may run the week's audit again: it reads the same sample and replaces that week's report.",
    "",
    "The [0.2.7 baseline](https://github.com/velella-sh/ebb/blob/v0.2.7/metrics/precision/2026-12-19.json) separates importers at or below 67.0% from those at or above 95.9%. A 90% floor allows at most one missed confirmation in ten. After four weeks the higher of this floor and the pooled Wilson lower bound applies. Existing rules stay available. A hold or two consecutive weeks with disagreements pause promotion. The pause column shows precision decisions only. Other safety checks can still block promotion. Manual and community submissions use separate review.",
    "",
    "| Importer | Sample | Coverage | Correctness | Precision | 95% interval | Disagreements | Unverified | 0.2.7 sample | 0.2.7 precision | Floor | Gate | Precision pause | Disputed claim |",
    "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- | --- | --- |",
    ...rows(reports).map((r) => "| " + r.join(" | ") + " |"),
    "",
    "<!-- precision:end -->",
  ].join("\n");
}
export function check(page: string, report: Report, reports = [report]) {
  const table = tables(page).find((t) => t[0]?.includes("Precision"));
  if (!page.includes("Audit date " + report.date) || JSON.stringify(table?.slice(1)) !== JSON.stringify(rows(reports)))
    throw Error("Published precision differs from " + report.date);
}
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const reports = await history();
  const report = reports.at(-1)!;
  if (process.argv[2] === "public") {
    const response = await fetch("https://velella.sh/ebb/accuracy/", { signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw Error(String(response.status));
    check(await response.text(), report, reports);
  } else {
    for (const [file, block] of [
      ["docs/accuracy.md", render(report, reports)],
      ["README.md", `<!-- precision:start -->\n${summary(report, "docs/accuracy.md")}\n<!-- precision:end -->`],
    ] as const) {
      const page = await readFile(file, "utf8");
      if (!page.includes("<!-- precision:start -->")) throw Error("Missing precision section in " + file);
      await writeFile(file, page.replace(/<!-- precision:start -->[\s\S]*?<!-- precision:end -->/, block));
    }
  }
}
