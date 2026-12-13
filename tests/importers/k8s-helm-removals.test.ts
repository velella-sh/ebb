import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createEbb } from "../../src/create.js";
import { REGISTRY_V2_SCHEMA_VERSION, validateRegistryV2 } from "../../src/registry.js";
import { k8sHelmCoverage } from "../../tools/coverage/k8s-helm-removals.js";
import {
  collectHelmEvidence,
  helmDeprecatedImporter,
  readHelmIndex,
  type HelmEvidence,
} from "../../tools/importers/helm-deprecated.js";
import {
  gateRemovals,
  kubernetesGateImporter,
  readGate,
  type GateSnapshot,
} from "../../tools/importers/kubernetes-gates.js";
import { runImporter } from "../../tools/importers/run.js";
import { readHelmSelection, type HelmSelection } from "../../tools/importers/selection/helm-top.js";

const read = (file: string) => readFileSync(file, "utf8");
const json = (file: string) => JSON.parse(read(file));
const recordedGates = json("tests/importers/recordings/k8s-helm-removals/kubernetes-gates.json") as GateSnapshot;
const recordedCharts = json("tests/importers/recordings/k8s-helm-removals/helm-deprecated.json") as HelmEvidence;
const selection = json("tools/importers/selection/helm-top.json") as HelmSelection;
const grafana = read("tests/importers/recordings/k8s-helm-removals/helm-publisher-grafana.yaml");
const context = {
  now: new Date("2026-12-05"),
  async fetchText(): Promise<string> {
    throw new Error("offline");
  },
};

test("Artifact Hub pages retain ranking, include deprecated chart candidates and reject drift", () => {
  const pages = json("tests/importers/recordings/k8s-helm-removals/helm-top-pages.json");
  const ranked = readHelmSelection(pages, "2026-12-05", 4);
  assert.deepEqual(ranked.charts.slice(0, 2), selection.charts.slice(0, 2));
  assert.deepEqual(ranked.charts.slice(2), selection.charts.slice(60, 62));
  assert.equal(selection.charts.length, 1000);
  assert.ok(selection.charts.some(([repo, name]) => repo === "grafana" && name === "promtail"));
  assert.throws(() => readHelmSelection(pages.slice().reverse(), "2026-12-05", 4), /star order/u);
  assert.throws(() => readHelmSelection([pages[0], pages[0]], "2026-12-05", 4), /repeated/u);
});

test("pinned Kubernetes front matter distinguishes stable, deprecated, alpha and active gates", async () => {
  const removed = gateRemovals(recordedGates);
  const byName = new Map(removed.map((entry) => [entry.name, entry]));
  assert.equal(removed.length, 232);
  assert.equal(removed.filter(({ release }) => release).length, 231);
  assert.equal(byName.get("APIListChunking")?.last?.stage, "stable");
  assert.equal(byName.get("APIListChunking")?.release, "1.33");
  assert.equal(byName.get("AllowServiceLBStatusOnNonLB")?.last?.stage, "deprecated");
  assert.equal(byName.get("DRAControlPlaneController")?.last?.stage, "alpha");
  assert.equal(byName.get("APIResponseCompression"), undefined);
  assert.equal(byName.get("DynamicProvisioningScheduling")?.reason, "No final Kubernetes minor in the source");
  const imported = await runImporter(kubernetesGateImporter(recordedGates), context);
  assert.equal(imported.rules.length, 154);
  const api = imported.rules.find(({ id }) => id.includes("apilistchunking"));
  assert.equal(api?.deadline, "2025-04-23");
  assert.match(api?.summary ?? "", /always enabled/u);
  assert.equal(api?.provenance.reviewer, "ebb-importer");
  assert.ok(
    imported.rules.every(({ sources }) => sources.every(({ archiveUrl, archivedAt }) => archiveUrl && archivedAt)),
  );
  assert.equal(api?.sources[1]?.archivedAt, "2026-12-04");
  assert.equal(api?.sources[2]?.archivedAt, "2026-11-20");
  assert.match(api?.sources[1]?.url ?? "", new RegExp(recordedGates.websiteCommit, "u"));
  const snippet = "---\ntitle: SomeGate\ncontent_type: feature_gate\nstages: []\nremoved: true\n---\n";
  assert.equal(readGate("some-gate.md", snippet)?.name, "SomeGate");
});

test("publisher index rounds never turn creation time or age into a deprecation date", async () => {
  const names = ["loki-stack", "promtail", "k8s-monitoring", "loki"];
  const observed = readHelmIndex("grafana", names, grafana);
  const actual = names.map((name) =>
    recordedCharts.observations.find((entry) => entry.repository === "grafana" && entry.name === name),
  );
  assert.deepEqual(
    observed.map(({ affected }) => affected),
    actual.map((entry) => entry?.affected),
  );
  assert.deepEqual(
    observed.map(({ affected }) => affected),
    ["all", "all", ["2.0.46", "1.6.54"], undefined],
  );
  let requests = 0;
  const chartSelection = {
    ...selection,
    charts: names.map((name): HelmSelection["charts"][number] => ["grafana", name, 1]),
  };
  const evidence = await collectHelmEvidence(
    chartSelection,
    { grafana: "https://grafana.github.io/helm-charts" },
    {
      ...context,
      async fetchText(url) {
        requests++;
        assert.equal(url, "https://grafana.github.io/helm-charts/index.yaml");
        return grafana;
      },
    },
  );
  assert.equal(requests, 1);
  const drafts = await runImporter(helmDeprecatedImporter(evidence), context);
  assert.equal(drafts.rules.length, 3);
  assert.ok(drafts.rules.every(({ deadline, replacements }) => !deadline && !replacements));
  const ignored = await collectHelmEvidence(chartSelection, {}, context);
  assert.equal(ignored.indexes.length, 0);
  assert.ok(ignored.observations.every(({ reason }) => reason));
});

test("publisher failures preserve the ranked repository order and do not hide other observations", async () => {
  const repositories = { first: "https://first.example", second: "https://second.example" };
  const selected: HelmSelection = {
    ...selection,
    repositories,
    charts: [
      ["first", "loki", 2],
      ["second", "loki-stack", 1],
    ],
  };
  let releaseFirst: () => void = () => {};
  const waitForSecond = new Promise<void>((resolve) => {
    releaseFirst = resolve;
  });
  const result = await collectHelmEvidence(selected, repositories, {
    ...context,
    async fetchText(url) {
      if (url === "https://first.example/index.yaml") {
        await waitForSecond;
        throw new Error("Index unavailable");
      }
      releaseFirst();
      return grafana;
    },
  });
  assert.deepEqual(
    result.observations.map(({ repository }) => repository),
    ["first", "second"],
  );
  assert.match(result.observations[0]?.reason ?? "", /Index unavailable/);
  assert.equal(result.observations[1]?.affected, "all");
  assert.deepEqual(
    result.indexes.map(({ repository }) => repository),
    ["second"],
  );
});

test("only an explicitly named active same-repository successor is drafted", () => {
  const chart = (version: string, deprecated: boolean, description: string) => ({
    version,
    deprecated,
    description,
    created: "2025-03-04T00:00:00Z",
  });
  const input = JSON.stringify({
    entries: {
      old: [chart("1.0.0", true, "Use demo/new instead.")],
      unrelated: [chart("1.0.0", true, "Use upstream/new instead.")],
      local: [chart("1.0.0", true, "Use the `new` chart instead.")],
      new: [chart("2.0.0", false, "")],
      conflict: [chart("1.0.0+a", true, ""), chart("1.0.0+b", false, "")],
    },
  });
  const [old, unrelated, local, conflict] = readHelmIndex("demo", ["old", "unrelated", "local", "conflict"], input);
  assert.equal(old?.successor, "new");
  assert.equal(unrelated?.successor, undefined);
  assert.equal(local?.successor, "new");
  assert.ok(conflict?.reason);
});

test("offline coverage matches checked-in metrics and the importer rules can be checked in isolation", async () => {
  const rules = [
    ...validateRegistryV2(json("registry/kubernetes.json")).rules,
    ...validateRegistryV2(json("registry/helm-charts.json")).rules,
  ];
  const baseline = k8sHelmCoverage(recordedGates, recordedCharts, rules);
  assert.deepEqual(baseline, json("metrics/coverage/k8s-helm-removals.json"));
  assert.equal(baseline.gates.releases["1.33"]?.removed, 16);
  const gate = await runImporter(kubernetesGateImporter(recordedGates), context);
  const helm = await runImporter(helmDeprecatedImporter(recordedCharts), context);
  const data = [...gate.rules, ...helm.rules];
  const staged = k8sHelmCoverage(recordedGates, recordedCharts, data);
  assert.equal(staged.gates.releases["1.33"]?.covered, 16);
  assert.equal(staged.helm.covered, 40);
  assert.equal(baseline.helm.observed, 423);
  assert.equal(baseline.helm.covered, 40);
  assert.equal(baseline.helm.chartWideDeprecated, 35);
  const overbroad = helm.rules.map((rule) =>
    rule.purl.endsWith("/grafana/k8s-monitoring") ? { ...rule, vers: "vers:semver/*" } : rule,
  );
  assert.equal(k8sHelmCoverage(recordedGates, recordedCharts, overbroad).helm.covered, 39);
  const client = createEbb({
    ecosystems: [
      { ecosystem: "kubernetes", rules: gate.rules },
      { ecosystem: "helm-charts", rules: helm.rules },
    ],
    asOf: "2026-12-05",
  });
  assert.equal(client.check("pkg:generic/kubernetes/feature-gate/APIListChunking", "1.33.0").status, "removed");
  assert.equal(client.check("pkg:generic/kubernetes/feature-gate/APIListChunking", "1.32.0").status, "ok");
  assert.equal(client.check("pkg:generic/helm-chart/grafana/loki-stack", "2.10.3").status, "deprecated");
  assert.equal(client.check("pkg:generic/helm-chart/grafana/k8s-monitoring", "4.6.2").status, "ok");
});

test("review samples retain verified archives and pending maintainer provenance", () => {
  const gate = validateRegistryV2({
    schemaVersion: REGISTRY_V2_SCHEMA_VERSION,
    ecosystem: "kubernetes",
    rules: json("importer-drafts/kubernetes-gates-review-sample.json").rules,
  });
  const helm = validateRegistryV2({
    schemaVersion: REGISTRY_V2_SCHEMA_VERSION,
    ecosystem: "helm-charts",
    rules: json("importer-drafts/helm-deprecated-review-sample.json").rules,
  });
  assert.equal(gate.rules.length, 2);
  assert.equal(helm.rules.length, 3);
  assert.ok(
    [...gate.rules, ...helm.rules].every(
      ({ sources, provenance }) =>
        provenance.reviewer === "ebb-importer" &&
        sources.every(({ archiveUrl, archivedAt }) => archiveUrl && archivedAt),
    ),
  );
  assert.equal(helm.rules.find(({ id }) => id.includes(".k8s-monitoring."))?.vers, "vers:semver/1.6.54|2.0.46");
  assert.ok(helm.rules.every(({ noDeadline }) => noDeadline?.reason === "vendor-gives-no-date"));
});
