import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { createCompatibilityReader, type KubernetesCompatibilityResult } from "../../src/compat.js";
import { scanCheckpoint } from "../../tools/importers/kit/checkpoint.js";
import {
  KUBERNETES_COMPONENTS,
  kubernetesCompatibilityImporter,
  parseKubernetesSkewPolicy,
  parseKubernetesSkewRows,
} from "../../tools/importers/kubernetes-compatibility.js";
import { manifestFreshness, importerManifest } from "../../tools/importers/manifest.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { execute } from "../../tools/importers/run.js";
import {
  eligibleKeys,
  KUBERNETES_COMPATIBILITY_SELECTION,
  readKubernetesCompatibilitySelection,
  rowKey,
  validateKubernetesCompatibilitySelection,
} from "../../tools/importers/selection/kubernetes-compatibility.js";
import type { CompatibilityImporter } from "../../tools/importers/types.js";

const recordingPath = "tests/importers/recordings/kubernetes-compatibility/fixture.json";
const metricPath = "metrics/coverage/kubernetes-compatibility.json";
const tablePath = "registry/tables/kubernetes-compatibility.compat.json";

async function replayTable() {
  return execute(kubernetesCompatibilityImporter(), { replay: recordingPath });
}

function ask(reader: ReturnType<typeof createCompatibilityReader>, query: unknown) {
  return (reader.supports as (value: never) => KubernetesCompatibilityResult).call(reader, query as never);
}

test("frozen selection baseline and resumed replay produce identical eligible keys and denominator", async () => {
  const selection = await readKubernetesCompatibilitySelection();
  validateKubernetesCompatibilitySelection(selection);
  const full = await replayTable();
  const baseline = selection.baseline;
  assert.deepEqual(baseline.eligibleKeys, eligibleKeys(full.table.rows));
  assert.equal(baseline.coverageDenominator, 9);
  assert.equal(
    baseline.digest,
    createHash("sha256")
      .update(`${baseline.eligibleKeys.join("\n")}\n`)
      .digest("hex"),
  );
  assert.equal(selection.inputs.length, 1);
  assert.ok(selection.inputs.every(({ sha256 }) => /^[a-f0-9]{64}$/u.test(sha256)));
  assert.equal(selection.cursor.resumeAfterPage, null);
  assert.ok(selection.skippedScopes.length >= 3);
  assert.equal(full.table.rows.length, 9);
  assert.deepEqual(full.notes, []);
  assert.deepEqual(JSON.parse(await readFile(tablePath, "utf8")), full.table);

  const recording = await readRecording(recordingPath);
  const directory = await mkdtemp(join(tmpdir(), "ebb-kubernetes-compatibility-"));
  try {
    let paused = false;
    try {
      const first = await scanCheckpoint(replayContext(recording), directory, "selection-pin", 0);
      await kubernetesCompatibilityImporter().import(first);
    } catch (error) {
      paused = /request cap \(0\)/u.test((error as Error).message);
      assert.equal(paused, true);
    }
    assert.equal(paused, true);
    const resumed = await scanCheckpoint(replayContext(recording), directory, "selection-pin", 10);
    const second = await kubernetesCompatibilityImporter().import(resumed);
    assert.deepEqual(second.table, full.table);
    assert.deepEqual(await replayTable(), full);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("directional skew encodes asymmetric offsets without reversing relationships", async () => {
  const { table } = await replayTable();
  const reader = createCompatibilityReader([table]);
  const policy = parseKubernetesSkewPolicy((await readRecording(recordingPath)).responses[0]!.body!);
  assert.deepEqual(policy.supportedMinors, ["1.38", "1.37", "1.36"]);
  assert.equal(policy.legacyThreshold, "1.25");
  const apiServer = policy.releases[0]!.relations.filter(({ base }) => base === KUBERNETES_COMPONENTS.apiServer);
  assert.deepEqual(
    apiServer.map(({ dependent, older, newer }) => [dependent, older, newer]),
    [
      [KUBERNETES_COMPONENTS.apiServer, 1, 1],
      [KUBERNETES_COMPONENTS.kubelet, 3, 0],
      [KUBERNETES_COMPONENTS.kubeProxy, 3, 0],
      [KUBERNETES_COMPONENTS.kubectl, 1, 1],
      [KUBERNETES_COMPONENTS.controllerManager, 1, 0],
      [KUBERNETES_COMPONENTS.scheduler, 1, 0],
      [KUBERNETES_COMPONENTS.cloudControllerManager, 1, 0],
    ],
  );
  assert.equal(table.rows.length, 9);
  assert.equal(reader.requirementsOf("pkg:generic/kube-apiserver", "1.38.0")[0]?.requires.length, 7);

  const valid = ask(reader, {
    apiServers: ["1.38.0"],
    components: [
      { purl: "pkg:generic/kubelet", version: "1.35.0" },
      { purl: "pkg:generic/kube-proxy", version: "1.35.0" },
      { purl: "pkg:generic/kubectl", version: "1.39.0" },
    ],
  });
  assert.equal(valid.status, "supported");
  assert.equal(
    valid.intersections.every(({ status }) => status === "matched"),
    true,
  );
  // Last permitted kubelet skew with a newer server and older kubectl counterexamples.
  assert.equal(
    ask(reader, {
      apiServers: ["1.38.0"],
      components: [{ purl: "pkg:generic/kubelet", version: "1.34.0" }],
    }).status,
    "not-supported",
  );
  assert.equal(
    ask(reader, {
      apiServers: ["1.38.0"],
      components: [{ purl: "pkg:generic/kubectl", version: "1.37.0" }],
    }).status,
    "supported",
  );
  assert.equal(
    ask(reader, {
      apiServers: ["1.38.0"],
      components: [{ purl: "pkg:generic/kubectl", version: "1.40.0" }],
    }).status,
    "not-supported",
  );
  // kubelet newer than kube-apiserver is rejected; older is permitted.
  assert.equal(
    ask(reader, {
      apiServers: ["1.37.0"],
      components: [{ purl: "pkg:generic/kubelet", version: "1.38.0" }],
    }).status,
    "not-supported",
  );
  assert.equal(
    ask(reader, {
      apiServers: ["1.38.0"],
      components: [{ purl: "pkg:generic/kubelet", version: "1.36.0" }],
    }).status,
    "supported",
  );
  // kube-proxy and kubelet check the documented symmetric three-minor window.
  assert.equal(
    ask(reader, {
      apiServers: ["1.38.0"],
      components: [
        { purl: "pkg:generic/kubelet", version: "1.35.0" },
        { purl: "pkg:generic/kube-proxy", version: "1.38.0" },
      ],
    }).status,
    "supported",
  );
  assert.equal(
    ask(reader, {
      apiServers: ["1.38.0"],
      components: [
        { purl: "pkg:generic/kubelet", version: "1.35.0" },
        { purl: "pkg:generic/kube-proxy", version: "1.39.0" },
      ],
    }).status,
    "not-supported",
  );
});

test("mixed control planes intersect allowed versions across explicit API servers", async () => {
  const { table } = await replayTable();
  const reader = createCompatibilityReader([table]);
  const rolling = ask(reader, {
    apiServers: ["1.38.0", "1.37.0"],
    components: [
      { purl: "pkg:generic/kubelet", version: "1.37.0" },
      { purl: "pkg:generic/kube-proxy", version: "1.35.0" },
      { purl: "pkg:generic/kubectl", version: "1.38.0" },
    ],
  });
  assert.equal(rolling.status, "supported");
  assert.equal(rolling.apiServerSkew.span, 1);
  assert.deepEqual(
    rolling.intersections.map(({ purl, vers }) => [purl, vers]),
    [
      ["pkg:generic/kubelet", "vers:semver/>=1.35.0|<1.38.0"],
      ["pkg:generic/kube-proxy", "vers:semver/>=1.35.0|<1.38.0"],
      ["pkg:generic/kubectl", "vers:semver/>=1.37.0|<1.39.0"],
    ],
  );
  // 1.38 kubelet is newer than the 1.37 API server; 1.39 kubectl is outside the intersection.
  assert.equal(
    ask(reader, {
      apiServers: ["1.38.0", "1.37.0"],
      components: [{ purl: "pkg:generic/kubelet", version: "1.38.0" }],
    }).status,
    "not-supported",
  );
  assert.equal(
    ask(reader, {
      apiServers: ["1.38.0", "1.37.0"],
      components: [{ purl: "pkg:generic/kubectl", version: "1.39.0" }],
    }).status,
    "not-supported",
  );
  assert.equal(
    ask(reader, {
      apiServers: ["1.38.0", "1.36.0"],
      components: [{ purl: "pkg:generic/kubelet", version: "1.36.0" }],
    }).status,
    "not-supported",
  );
  // Unlisted releases are unknown instead of inheriting the latest policy.
  assert.equal(
    ask(reader, {
      apiServers: ["1.35.0"],
      components: [{ purl: "pkg:generic/kubelet", version: "1.33.0" }],
    }).status,
    "unknown",
  );
});

test("parser boundaries reject incomplete policy pages and preserve directional notes", async () => {
  const fixture = await readRecording(recordingPath);
  const body = fixture.responses[0]!.body!;
  assert.throws(() => parseKubernetesSkewPolicy("<html><body>Version skew policy</body></html>"), /expected/u);
  const rows = parseKubernetesSkewRows(body, "2026-12-22");
  assert.equal(rows.length, 9);
  assert.ok(
    rows.every(
      ({ kind, source }) =>
        kind === "documented" && source.url === "https://kubernetes.io/releases/version-skew-policy/",
    ),
  );
  assert.ok(rows.every(({ source }) => source.accessedAt === "2026-12-22"));
  const api = rows.find(({ id }) => id === "kubernetes-compatibility.kube-apiserver.1.38");
  assert.ok(api);
  assert.match(api.note ?? "", /kubelet older 3, newer 0/u);
  assert.match(api.note ?? "", /kubectl older 1, newer 1/u);
  const ids = rows.map(({ id }) => id);
  assert.equal(new Set(ids).size, ids.length);
});

test("checked-in coverage separates fixed cohort, unique facts, unresolved records and freshness", async () => {
  const { table } = await replayTable();
  const selection = await readKubernetesCompatibilitySelection();
  const metric = JSON.parse(await readFile(metricPath, "utf8")) as {
    schemaVersion: string;
    measuredAt: string;
    commit: string;
    baseline: { eligibleKeys: number; coverageDenominator: number; uniqueVerifiedFacts: number };
    candidate: {
      uniqueVerifiedFacts: number;
      coverageDenominator: number;
      fixedCohortCovered: number;
      addedUniqueVerifiedFacts: number;
      inventoryRows: number;
    };
    unresolvedRecords: unknown[];
    sourceAge: { accessedAt: string; days: number; maxAgeDays: number };
    precision: { checkedCases: number; verifiedCases: number; ratio: number };
    replay: { identicalOnRepeat: boolean };
  };
  assert.equal(metric.schemaVersion, "ebb.metrics.v1");
  assert.match(metric.commit, /^[a-f0-9]{40}$/u);
  assert.equal(metric.baseline.coverageDenominator, selection.baseline.coverageDenominator);
  assert.equal(metric.baseline.eligibleKeys, selection.baseline.eligibleKeys.length);
  assert.equal(metric.baseline.uniqueVerifiedFacts, 0);
  assert.equal(metric.candidate.coverageDenominator, selection.baseline.coverageDenominator);
  assert.equal(metric.candidate.uniqueVerifiedFacts, new Set(table.rows.map(rowKey)).size);
  assert.ok(metric.candidate.uniqueVerifiedFacts > metric.baseline.uniqueVerifiedFacts);
  assert.equal(
    metric.candidate.addedUniqueVerifiedFacts,
    metric.candidate.uniqueVerifiedFacts - metric.baseline.uniqueVerifiedFacts,
  );
  assert.equal(metric.candidate.fixedCohortCovered, 9);
  assert.equal(metric.candidate.inventoryRows, table.rows.length);
  assert.deepEqual(metric.unresolvedRecords, []);
  assert.equal(metric.sourceAge.accessedAt, "2026-12-22");
  assert.ok(metric.sourceAge.days >= 0 && metric.sourceAge.days <= metric.sourceAge.maxAgeDays);
  assert.equal(metric.precision.ratio, 1);
  assert.ok(metric.precision.checkedCases > 0 && metric.precision.checkedCases === metric.precision.verifiedCases);
  assert.equal(metric.replay.identicalOnRepeat, true);

  const entry = importerManifest.find(({ id }) => id === "kubernetes-compatibility");
  assert.ok(entry);
  assert.equal(entry.schedule, "monthly");
  assert.equal(entry.registryFile, tablePath);
  assert.equal(manifestFreshness().maxAgeDays["kubernetes-compatibility"], 30);
  assert.ok(JSON.parse(await readFile(KUBERNETES_COMPATIBILITY_SELECTION, "utf8")));
});

test("failed imports preserve the promoted table snapshot", async () => {
  const before = await readFile(tablePath, "utf8");
  const importer: CompatibilityImporter = kubernetesCompatibilityImporter();
  await assert.rejects(
    importer.import({
      now: new Date("2026-12-22T12:00:00Z"),
      async fetchText() {
        throw new Error("GET version-skew-policy failed: HTTP 503");
      },
    }),
    /HTTP 503/u,
  );
  assert.equal(await readFile(tablePath, "utf8"), before);
});
