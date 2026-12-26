import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

import { check, rulesFor } from "@velella/ebb";

const gate = "pkg:generic/kubernetes/feature-gate/";
const grafana = "pkg:generic/helm-chart/grafana/";
const announcement = "https://kubernetes.io/blog/2025/04/23/kubernetes-v1-33-release/";
const index = "https://grafana.github.io/helm-charts/index.yaml";
const asOf = "2026-12-05";
type Match = { ruleId: string; date?: string | null; sources: Array<{ url: string }> };
type Case = [purl: string, version: string, status: string, deadline?: string | null, source?: string];
// A removal from 1.33 is a finished line, so earlier versions are before-oldest-line (ELF-MATCH-08).
const cases: Case[] = [
  [gate + "APIListChunking", "1.33.0", "removed", "2025-04-23", announcement],
  [gate + "APIListChunking", "1.32.0", "no-data"],
  [gate + "CPUManager", "1.33.0", "removed", "2025-04-23", announcement],
  [gate + "CPUManager", "1.32.0", "no-data"],
  [grafana + "loki-stack", "2.10.3", "deprecated", null, index],
  [grafana + "promtail", "6.17.1", "deprecated", null, index],
  [grafana + "k8s-monitoring", "1.6.54", "deprecated", null, index],
  [grafana + "k8s-monitoring", "2.0.46", "deprecated", null, index],
  [grafana + "k8s-monitoring", "4.6.2", "ok"],
  [grafana + "loki", "7.7.0", "no-data"],
];

console.log("| Component and version | Verdict | Deadline | Evidence |");
console.log("| --- | --- | --- | --- |");
for (const [purl, version, status, deadline, source] of cases) {
  const component = `${purl}@${version}`;
  const result = check(purl, version, { asOf });
  assert.equal(result.status, status, component);

  const cli = spawnSync("npx", ["--offline", "--no", "@velella/ebb", "check", component, "--as-of", asOf, "--json"], {
    encoding: "utf8",
  });
  if (cli.error) throw cli.error;
  assert.ok(cli.stdout, cli.stderr);
  const cliResult = JSON.parse(cli.stdout) as { status: string; matches: Match[] };
  assert.equal(cliResult.status, status, component);

  if (source) {
    const rule = rulesFor(purl).find((candidate) => candidate.event === status);
    assert.ok(rule, component);
    assert.equal(rule.deadline ?? null, deadline, component);
    assert.ok(
      rule.sources.some(({ url }) => url === source),
      component,
    );
    for (const { matches } of [result, cliResult] as Array<{ matches: Match[] }>) {
      const match: Match | undefined = matches.find((candidate: Match) => candidate.ruleId === rule.id);
      assert.ok(match, component);
      assert.equal(match.date ?? null, deadline, component);
      assert.ok(
        match.sources.some(({ url }) => url === source),
        component,
      );
    }
  } else {
    assert.equal(result.matches.length, 0, component);
    assert.equal(cliResult.matches.length, 0, component);
  }
  console.log(`| \`${component}\` | ${status} | ${deadline ?? "—"} | ${source ?? "—"} |`);
}
