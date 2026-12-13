import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { BUNDLED_ECOSYSTEMS } from "../src/data/ecosystems.js";
import { validateRegistryV2 } from "../src/registry.js";
import { helmChartPurl, helmDeprecatedImporter, type HelmEvidence } from "../tools/importers/helm-deprecated.js";

async function registry() {
  return validateRegistryV2(JSON.parse(await readFile("registry/helm-charts.json", "utf8")));
}
const CHART = /^pkg:generic\/helm-chart\/([a-z0-9._-]+)\/([a-z0-9._-]+)$/;
const REPOSITORY = /^pkg:generic\/helm-repository\/[a-z0-9._-]+$/;

test("the Helm chart registry is bundled and holds only its own rules", async () => {
  assert.ok(BUNDLED_ECOSYSTEMS.includes("helm-charts"));
  const { ecosystem, rules } = await registry();
  assert.equal(ecosystem, "helm-charts");
  assert.ok(rules.length >= 40);
  for (const rule of rules) {
    assert.equal(rule.ecosystem, "helm-charts", rule.id);
    assert.ok(CHART.test(rule.purl), `${rule.id} has a purl outside the chart contract`);
  }
});

test("every chart rule cites the publisher index and an explicit deprecation, never age", async () => {
  const charts = (await registry()).rules.filter(({ purl }) => CHART.test(purl));
  assert.ok(charts.length >= 40);
  for (const rule of charts) {
    const [, repository, name] = CHART.exec(rule.purl)!;
    assert.equal(rule.id, `kubernetes.helm-chart.${repository}.${name}.deprecated`);
    assert.equal(rule.event, "deprecated", rule.id);
    assert.match(rule.vers, /^vers:semver\/(\*|[0-9][^|]*(\|[0-9][^|]*)*)$/, rule.id);
    assert.ok(
      rule.sources.some(({ url }) => url.endsWith("/index.yaml")),
      `${rule.id} must cite the publisher's own index`,
    );
    assert.ok(
      rule.sources.every(({ accessedAt }) => accessedAt),
      rule.id,
    );
    assert.equal(rule.noDeadline?.reason, "vendor-gives-no-date", rule.id);
    assert.equal(rule.deadline, undefined, rule.id);
    assert.equal(rule.provenance.importer, "helm-deprecated", rule.id);
    assert.ok(rule.provenance.reviewedAt, rule.id);
    assert.ok(
      (rule.provenance.checks ?? []).some(({ check, result }) => check === "schema" && result === "pass"),
      rule.id,
    );
  }
});

test("documented end dates come from the Helm project notice", async () => {
  const kubernetes = validateRegistryV2(JSON.parse(await readFile("registry/kubernetes.json", "utf8")));
  const repositories = kubernetes.rules.filter(({ purl }) => REPOSITORY.test(purl));
  assert.deepEqual(repositories.map(({ purl }) => purl).sort(), [
    "pkg:generic/helm-repository/incubator",
    "pkg:generic/helm-repository/stable",
  ]);
  for (const rule of repositories) {
    assert.equal(rule.event, "end-of-life");
    assert.equal(rule.deadline, "2020-11-13");
    assert.ok(rule.sources.some(({ url }) => url === "https://helm.sh/blog/charts-repo-deprecation/"));
  }
});

test("age alone never produces a chart rule", async () => {
  const release = (version: string, deprecated: boolean) => ({
    version,
    deprecated,
    created: "2016-01-01T00:00:00Z",
    description: "Not touched in a decade.",
  });
  const evidence: HelmEvidence = {
    selectionDate: "2026-12-05",
    indexes: [{ repository: "acme", url: "https://charts.example.com/index.yaml", sha256: "0".repeat(64) }],
    observations: [
      { repository: "acme", name: "ancient", newest: release("1.0.0", false) },
      { repository: "acme", name: "unreadable", reason: "The index entry has no valid version." },
      { repository: "acme", name: "flagged", newest: release("1.0.0", true), affected: "all" },
    ],
  };
  const { rules, notes } = await helmDeprecatedImporter(evidence).import({
    now: new Date("2026-12-05"),
    async fetchText() {
      throw new Error("offline");
    },
  });
  assert.deepEqual(
    rules.map(({ purl }) => purl),
    [helmChartPurl("acme", "flagged")],
  );
  assert.ok(rules.every(({ ecosystem, event }) => ecosystem === "helm-charts" && event === "deprecated"));
  assert.deepEqual(notes, ["acme/unreadable: The index entry has no valid version."]);
});
