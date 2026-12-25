import { metric } from "../../tools/metrics/header.js";
import { toolWorkspace } from "../tool-workspace.js";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test, describe } from "node:test";
import { createEbb } from "../../src/create.js";
import { REGISTRY_V2_SCHEMA_VERSION, validateRegistryV2 } from "../../src/registry.js";
import { k8sHelmCoverage } from "../../tools/coverage/k8s-helm-removals.js";
import {
  collectHelmEvidence,
  helmDeprecatedImporter,
  readHelmIndex,
  type HelmEvidence,
  helmChartPurl,
  selectedHelmImporter,
} from "../../tools/importers/helm-deprecated.js";
import {
  gateRemovals,
  kubernetesGateImporter,
  readGate,
  type GateSnapshot,
  readGateDirectory,
} from "../../tools/importers/kubernetes-gates.js";
import { runImporter } from "../../tools/importers/run.js";
import { readHelmSelection, type HelmSelection } from "../../tools/importers/selection/helm-top.js";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
  assert.deepEqual(metric(baseline), json("metrics/coverage/k8s-helm-removals.json"));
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
  assert.deepEqual(
    [
      client.check("pkg:generic/kubernetes/feature-gate/APIListChunking", "1.32.0").status,
      client.check("pkg:generic/kubernetes/feature-gate/APIListChunking", "1.32.0").reason,
    ],
    ["no-data", "before-oldest-line"],
  );
  assert.equal(client.check("pkg:generic/helm-chart/grafana/loki-stack", "2.10.3").status, "deprecated");
  assert.equal(client.check("pkg:generic/helm-chart/grafana/k8s-monitoring", "4.6.2").status, "ok");
});

test("review samples retain verified archives and pending maintainer provenance", () => {
  const gate = validateRegistryV2({
    schemaVersion: REGISTRY_V2_SCHEMA_VERSION,
    ecosystem: "kubernetes",
    rules: json("tests/fixtures/importer-reviews/kubernetes-gates-review-sample.json").rules,
  });
  const helm = validateRegistryV2({
    schemaVersion: REGISTRY_V2_SCHEMA_VERSION,
    ecosystem: "helm-charts",
    rules: json("tests/fixtures/importer-reviews/helm-deprecated-review-sample.json").rules,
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

const script = join(process.cwd(), "dist", "tools", "importers", "helm-deprecated.js");
const ctx = { now: new Date("2026-12-07T00:00:00Z"), fetchText: async () => "" };

const newest = { version: "2.0.0", deprecated: true, created: "2026-01-01T00:00:00Z" };

const evidence: HelmEvidence = {
  selectionDate: "2026-12-01",
  indexes: [{ repository: "acme", url: "https://acme.test/index.yaml", sha256: "x" }],
  observations: [
    { repository: "acme", name: "all", newest, affected: "all", successor: "next", reason: "r1" },
    {
      repository: "acme",
      name: "some",
      newest: { ...newest, deprecated: false },
      affected: ["1.0.0", "1.10.0", "1.2.0"],
    },
    { repository: "acme", name: "none", reason: "No data" },
    { repository: "unknown", name: "orphan", newest, affected: "all" },
  ],
};

test("importer turns observations into rules and notes from static evidence", async () => {
  const importer = helmDeprecatedImporter(evidence);
  assert.equal(importer.sources.length, 1);
  const { rules, notes } = await importer.import(ctx);
  assert.equal(rules.length, 2);
  assert.deepEqual(notes, ["acme/all: r1", "acme/none: No data"]);
  const all = rules.find((r) => r.id.endsWith(".all.deprecated"));
  assert.equal(all?.vers, "vers:semver/*");
  assert.match(all?.title ?? "", /is deprecated/);
  assert.equal(all?.replacements?.[0]?.purl, helmChartPurl("acme", "next"));
  const some = rules.find((r) => r.id.endsWith(".some.deprecated"));
  assert.equal(some?.vers, "vers:semver/1.0.0|1.2.0|1.10.0");
  assert.match(some?.title ?? "", /has deprecated versions/);
  assert.equal(some?.replacements, undefined);
});

test("importer with a function input lists approved publisher indexes", async () => {
  const importer = helmDeprecatedImporter(async () => evidence);
  assert.ok(importer.sources.length > 5);
  assert.ok(importer.sources.every((s) => s.url.endsWith("index.yaml")));
  assert.ok(importer.sources.some((s) => s.url === "https://repo.broadcom.com/bitnami-files/index.yaml"));
  const { rules } = await importer.import(ctx);
  assert.equal(rules.length, 2);
});

test("selected importer reports unreachable publishers as notes", async () => {
  const { rules, notes } = await selectedHelmImporter.import({
    now: ctx.now,
    fetchText: async () => {
      throw new Error("offline in test");
    },
  });
  assert.equal(rules.length, 0);
  assert.ok(notes.length > 0);
  assert.ok(
    notes.some((n) => n.includes("could not be inspected") || n.includes("awaits verification") || n.includes("OCI")),
  );
});

test("readHelmIndex rejects a missing entries map and flags ambiguous charts", () => {
  assert.throws(() => readHelmIndex("r", ["a"], "foo: 1"), /Missing entries/);
  assert.throws(() => readHelmIndex("r", ["a"], "entries: [1]"), /Missing entries/);
});

test("cli builds evidence from recorded publisher indexes", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-helm-cli-"));
  try {
    const indexes = join(dir, "indexes");
    await mkdir(indexes);
    await writeFile(
      join(indexes, "acme.yaml"),
      [
        "entries:",
        "  old:",
        "    - version: 1.0.0",
        '      created: "2026-01-01T00:00:00Z"',
        "      deprecated: true",
        "      description: use acme/new instead",
        "  new:",
        "    - version: 1.0.0",
        '      created: "2026-01-01T00:00:00Z"',
      ].join("\n"),
    );
    await writeFile(join(indexes, "ignored.txt"), "x");
    const selection = join(dir, "selection.json");
    await writeFile(
      selection,
      JSON.stringify({
        checkedAt: "2026-12-01",
        repositories: { acme: "https://acme.test/charts" },
        charts: [["acme", "old", 5]],
      }),
    );
    const out = join(dir, "evidence.json");
    const ok = spawnSync(process.execPath, [script, selection, indexes, out], { encoding: "utf8" });
    assert.equal(ok.status, 0, ok.stderr);
    const report = JSON.parse(await readFile(out, "utf8"));
    assert.equal(report.indexes[0].repository, "acme");
    assert.equal(report.observations[0].affected, "all");
    assert.equal(report.observations[0].successor, "new");

    const missing = spawnSync(process.execPath, [script], { encoding: "utf8" });
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /Usage: helm-deprecated/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

describe("kubernetes gates scenarios", () => {
  const SHA = "a".repeat(40);
  const script = join(process.cwd(), "dist", "tools", "importers", "kubernetes-gates.js");

  function gateText(
    title: string,
    removed: boolean | string | undefined,
    toVersion: string | undefined,
    stage = "stable",
  ) {
    const lines = ["---", `title: ${title}`, "content_type: feature_gate"];
    if (removed !== undefined) lines.push(`removed: ${removed}`);
    lines.push("stages:", `  - stage: ${stage}`, "    defaultValue: true", '    fromVersion: "1.20"');
    if (toVersion) lines.push(`    toVersion: "${toVersion}"`);
    lines.push("---", "body");
    return lines.join("\n");
  }

  test("readGate parses front matter and rejects malformed input", () => {
    const gate = readGate("a.md", gateText("Alpha", true, "1.27"));
    assert.equal(gate?.name, "Alpha");
    assert.equal(gate?.removed, true);
    assert.equal(gate?.stages[0]?.toVersion, "1.27");
    assert.equal(readGate("a.md", gateText("Alpha", undefined, undefined))?.removed, false);
    assert.equal(readGate("a.md", "---\ncontent_type: concept\n---\n"), undefined);
    assert.throws(() => readGate("a.md", "no front matter"), /missing YAML front matter/);
    assert.throws(() => readGate("a.md", "---\ncontent_type: feature_gate\ntitle: 1bad\nstages: []\n---\n"), /invalid/);
    assert.throws(() => readGate("bad name.md", gateText("Alpha", true, "1.27")), /invalid feature gate/);
    assert.throws(() => readGate("a.md", gateText("Alpha", '"yes"', "1.27")), /invalid removed flag/);
  });

  test("readGateDirectory validates commit data and duplicate gates", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ebb-gates-"));
    try {
      assert.throws(() => readGateDirectory(dir, "short"), /full Kubernetes website commit/);
      assert.throws(() => readGateDirectory(dir, SHA, "not-a-date"), /YYYY-MM-DD/);
      assert.throws(() => readGateDirectory(dir, SHA), /No Kubernetes feature gate/);
      await writeFile(join(dir, "a.md"), gateText("Alpha", true, "1.27"));
      await writeFile(join(dir, "b.md"), gateText("alpha", true, "1.27"));
      await writeFile(join(dir, "note.txt"), "ignored");
      assert.throws(() => readGateDirectory(dir, SHA), /Duplicate feature gate/);
      await rm(join(dir, "b.md"));
      const snapshot = readGateDirectory(dir, SHA, "2026-01-02");
      assert.equal(snapshot.websiteCommitDate, "2026-01-02");
      assert.equal(snapshot.gates.length, 1);
      assert.equal(readGateDirectory(dir, SHA).websiteCommitDate, undefined);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  const entry = (name: string, last: object | undefined, removed = true) =>
    ({ name, file: `${name}.md`, sha256: "x", removed, stages: last ? [last] : [] }) as never;

  function snapshotOf(): GateSnapshot {
    return {
      websiteCommit: SHA,
      websiteCommitDate: "2026-01-02",
      gates: [
        entry("Good", { stage: "stable", defaultValue: true, fromVersion: "1.20", toVersion: "1.27" }),
        entry("Beta", { stage: "beta", defaultValue: false, fromVersion: "1.20", toVersion: "1.27" }),
        entry("NoMinor", { stage: "stable", defaultValue: true, fromVersion: "1.20" }),
        entry("Old", { stage: "stable", defaultValue: true, fromVersion: "1.1", toVersion: "1.10" }),
        entry("BadStage", { stage: "weird", defaultValue: true, fromVersion: "1.20", toVersion: "1.27" }),
        entry("BadDefault", { stage: "stable", defaultValue: "x", fromVersion: "1.20", toVersion: "1.27" }),
        entry("Unannounced", { stage: "stable", defaultValue: true, fromVersion: "1.20", toVersion: "1.60" }),
        entry("NoStages", undefined),
        entry("Kept", { stage: "stable", defaultValue: true, fromVersion: "1.20" }, false),
      ],
    };
  }

  test("gateRemovals explains every unusable removal", () => {
    const reasons = Object.fromEntries(gateRemovals(snapshotOf()).map((r) => [r.name, r.reason]));
    assert.equal(reasons.Good, undefined);
    assert.equal(reasons.Beta, undefined);
    assert.match(reasons.NoMinor ?? "", /No final Kubernetes minor/);
    assert.match(reasons.Old ?? "", /before Kubernetes 1\.25/);
    assert.match(reasons.BadStage ?? "", /Unusable final stage/);
    assert.match(reasons.BadDefault ?? "", /Unusable final stage/);
    assert.match(reasons.Unannounced ?? "", /No verified release announcement/);
    assert.match(reasons.NoStages ?? "", /No final Kubernetes minor/);
    assert.equal("Kept" in reasons, false);
  });

  test("importer emits rules, notes, and requires a snapshot", async () => {
    const ctx = { now: new Date("2026-12-07T00:00:00Z"), fetchText: async () => "" };
    await assert.rejects(() => kubernetesGateImporter().import(ctx), /--gate-website/);
    const withDate = await kubernetesGateImporter(snapshotOf()).import(ctx);
    assert.equal(withDate.rules.length, 2);
    const good = withDate.rules.find((r) => r.id.includes(".good."));
    assert.match(good?.summary ?? "", /always enabled/);
    assert.ok(good?.sources.some((s) => s.archiveUrl?.includes(SHA)));
    const beta = withDate.rules.find((r) => r.id.includes(".beta."));
    assert.doesNotMatch(beta?.summary ?? "", /always/);
    assert.equal(withDate.notes.length, 6);

    const undated = { ...snapshotOf() } as { websiteCommitDate?: string } & GateSnapshot;
    delete undated.websiteCommitDate;
    const result = await kubernetesGateImporter(undated).import(ctx);
    assert.ok(result.rules[0]?.sources.every((s) => (s.title.includes("pinned") ? s.archiveUrl === undefined : true)));
  });

  test("cli writes a snapshot file and rejects missing arguments", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ebb-gates-cli-"));
    try {
      await writeFile(join(dir, "a.md"), gateText("Alpha", true, "1.27"));
      const out = join(dir, "snapshot.json");
      const ok = spawnSync(process.execPath, [script, dir, SHA, out, "2026-01-02"], { encoding: "utf8" });
      assert.equal(ok.status, 0, ok.stderr);
      assert.equal(JSON.parse(await readFile(out, "utf8")).gates[0].name, "Alpha");
      const bad = spawnSync(process.execPath, [script], { encoding: "utf8" });
      assert.notEqual(bad.status, 0);
      assert.match(bad.stderr, /Usage: kubernetes-gates/);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

test("Helm selection CLI assembles ranked pages and stops at 1000 charts", (t) => {
  const { write, read, run } = toolWorkspace(t);
  const repository = { kind: 0, name: "charts", url: "https://example.org/charts" };
  const charts = Array.from({ length: 1001 }, (_, i) => ({ name: "chart-" + i, stars: 1000 - i, repository }));
  write("first", JSON.stringify({ packages: charts.slice(0, 500) }));
  write("last", JSON.stringify({ packages: charts.slice(500) }));
  const result = run("importers/selection/helm-top", "2026-12-10", "top", "first", "last");
  assert.equal(result.status, 0, result.stderr);
  const selection = JSON.parse(read("top"));
  assert.equal(selection.charts.length, 1000);
  assert.deepEqual(selection.charts.at(-1), ["charts", "chart-999", 1]);
});
