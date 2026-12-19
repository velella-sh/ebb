import { metric } from "../metrics/header.js";
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { validateRegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { ruleCoversLineRange } from "../../src/rule-versions.js";
import { versContains } from "../../src/vers.js";
import { helmChartPurl, type HelmEvidence } from "../importers/helm-deprecated.js";
import { gateRemovals, type GateSnapshot } from "../importers/kubernetes-gates.js";

export function k8sHelmCoverage(gates: GateSnapshot, charts: HelmEvidence, rules: readonly RegistryV2Rule[]) {
  const releases = new Map<string, { removed: number; covered: number }>();
  const gateGaps: { name: string; release?: string; reason: string }[] = [];
  for (const { name, release, reason, announcement } of gateRemovals(gates)) {
    if (!release || reason) {
      gateGaps.push({ name, ...(release ? { release } : {}), reason: reason ?? "Removal release unresolved" });
    }
    if (!release) continue;
    const count = releases.get(release) ?? { removed: 0, covered: 0 };
    count.removed++;
    if (!reason) {
      const purl = `pkg:generic/kubernetes/feature-gate/${name}`;
      const covers = rules.some(
        (rule) =>
          rule.purl === purl &&
          rule.event === "removed" &&
          rule.deadline === announcement?.date &&
          ruleCoversLineRange(rule.vers, `vers:semver/>=${release}.0`),
      );
      if (covers) count.covered++;
      else gateGaps.push({ name, release, reason: "No registry rule covers the verified removal date and range" });
    }
    releases.set(release, count);
  }
  const chartGaps: { chart: string; reason: string }[] = [];
  let chartWideDeprecated = 0;
  let olderOnly = 0;
  let covered = 0;
  let observed = 0;
  for (const { repository, name, newest, affected, reason } of charts.observations) {
    const chart = `${repository}/${name}`;
    if (!newest) {
      chartGaps.push({ chart, reason: reason ?? "Publisher facts are missing" });
      continue;
    }
    observed++;
    if (!affected) continue;
    if (affected === "all") chartWideDeprecated++;
    else olderOnly++;
    const candidates = rules.filter(
      (rule) => rule.purl === helmChartPurl(repository, name) && rule.event === "deprecated",
    );
    const matches =
      affected === "all"
        ? candidates.some(({ vers }) => vers === "vers:semver/*")
        : affected.every((version) => candidates.some(({ vers }) => versContains(vers, version))) &&
          !candidates.some(({ vers }) => versContains(vers, newest.version));
    if (matches) covered++;
    else chartGaps.push({ chart, reason: "Registry coverage does not match the publisher's flagged chart versions" });
  }
  return {
    websiteCommit: gates.websiteCommit,
    selectionDate: charts.selectionDate,
    gates: {
      inspected: gates.gates.length,
      releases: Object.fromEntries([...releases].sort(([a], [b]) => Number(a.split(".")[1]) - Number(b.split(".")[1]))),
      gaps: gateGaps,
    },
    helm: { selected: charts.observations.length, observed, chartWideDeprecated, olderOnly, covered, gaps: chartGaps },
  };
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));
  const report = k8sHelmCoverage(
    json("tests/importers/recordings/k8s-helm-removals/kubernetes-gates.json"),
    json("tests/importers/recordings/k8s-helm-removals/helm-deprecated.json"),
    [
      ...validateRegistryV2(json("registry/kubernetes.json")).rules,
      ...validateRegistryV2(json("registry/helm-charts.json")).rules,
    ],
  );
  writeFileSync("metrics/coverage/k8s-helm-removals.json", `${JSON.stringify(metric(report), null, 2)}\n`);
}
