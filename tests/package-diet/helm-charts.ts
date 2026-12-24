import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";

import { check, rulesFor } from "@velella/ebb";

const chart = "pkg:generic/helm-chart/grafana/";
const repository = "pkg:generic/helm-repository/";
const index = "https://grafana.github.io/helm-charts/index.yaml";
const notice = "https://helm.sh/blog/charts-repo-deprecation/";
const asOf = "2026-12-05";

type Match = { ruleId: string; date?: string | null; sources: Array<{ url: string }> };
type Result = { status: string; matches: Match[]; coverage?: string };
/**
 * Every case names the verdict, the affected range of the matching rule and the evidence it must cite.
 * `declared: false` marks a chart without any explicit lifecycle declaration. That result must stay distinct
 * from a supported chart that has a rule for other versions.
 */
type Case = {
  purl: string;
  version: string;
  status: "deprecated" | "end-of-life" | "ok" | "no-data";
  declared: boolean;
  vers?: string;
  deadline?: string;
  source?: string;
};
const cases: Case[] = [
  {
    purl: chart + "loki-stack",
    version: "2.10.3",
    status: "deprecated",
    declared: true,
    vers: "vers:semver/*",
    source: index,
  },
  {
    purl: chart + "promtail",
    version: "6.17.1",
    status: "deprecated",
    declared: true,
    vers: "vers:semver/*",
    source: index,
  },
  {
    purl: chart + "k8s-monitoring",
    version: "1.6.54",
    status: "deprecated",
    declared: true,
    vers: "vers:semver/1.6.54|2.0.46",
    source: index,
  },
  {
    purl: chart + "k8s-monitoring",
    version: "2.0.46",
    status: "deprecated",
    declared: true,
    vers: "vers:semver/1.6.54|2.0.46",
    source: index,
  },
  { purl: chart + "k8s-monitoring", version: "4.6.2", status: "ok", declared: true },
  {
    purl: repository + "stable",
    version: "1.0.0",
    status: "end-of-life",
    declared: true,
    vers: "vers:semver/*",
    deadline: "2020-11-13",
    source: notice,
  },
  {
    purl: repository + "incubator",
    version: "1.0.0",
    status: "end-of-life",
    declared: true,
    vers: "vers:semver/*",
    deadline: "2020-11-13",
    source: notice,
  },
  { purl: chart + "loki", version: "7.7.0", status: "no-data", declared: false },
  { purl: "pkg:generic/helm-chart/unlisted/example", version: "1.0.0", status: "no-data", declared: false },
];

console.log("| Chart and version | Verdict | Affected range | Deadline | Evidence |");
console.log("| --- | --- | --- | --- | --- |");
for (const { purl, version, status, declared, vers, deadline, source } of cases) {
  const component = `${purl}@${version}`;
  const sdk = check(purl, version, { asOf }) as Result;
  const cli = spawnSync("npx", ["--offline", "--no", "@velella/ebb", "check", component, "--as-of", asOf, "--json"], {
    encoding: "utf8",
  });
  if (cli.error) throw cli.error;
  assert.ok(cli.stdout, cli.stderr);
  const installed = JSON.parse(cli.stdout) as Result;

  for (const result of [sdk, installed]) {
    assert.equal(result.status, status, component);
    // A chart without a declaration reports no coverage. A supported chart with a rule does not.
    assert.equal(result.coverage, declared ? undefined : "none", component);
    if (!source) assert.equal(result.matches.length, 0, component);
  }
  if (source) {
    const rule = rulesFor(purl).find((candidate) => candidate.event === status);
    assert.ok(rule, component);
    assert.equal(rule.vers, vers, component);
    assert.equal(rule.deadline, deadline, component);
    assert.ok(
      rule.sources.some((candidate) => candidate.url === source),
      component,
    );
    for (const result of [sdk, installed]) {
      const match: Match | undefined = result.matches.find((candidate: Match) => candidate.ruleId === rule.id);
      assert.ok(match, component);
      assert.equal(match.date ?? undefined, deadline, component);
      assert.ok(
        match.sources.some(({ url }) => url === source),
        component,
      );
    }
  }
  console.log(
    `| \`${component}\` | ${status}${declared ? "" : " (undeclared)"} | ${vers ?? "—"} | ${deadline ?? "—"} | ${source ?? "—"} |`,
  );
}
