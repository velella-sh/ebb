import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { classifyPackageMaintenance, type PackageMaintenanceEvidence } from "../../src/index.js";
import { measure, report, RESULT_FILE, SAMPLE_FILE } from "../../tools/precision/package-maintenance.js";

const observedAt = "2026-12-28";
const source = { url: "https://example.test/maintenance", title: "Test publisher", accessedAt: observedAt };
const finished = { kind: "feature-complete-with-maintenance", observedAt, source } as const;
const ended = { kind: "maintainer-ended-maintenance", observedAt, source } as const;
const registry = { kind: "registry-abandoned", confidence: "confirmed", observedAt, source } as const;
const archive = { kind: "repository-archived", confidence: "confirmed", observedAt, source } as const;
const silence = {
  kind: "publication-inactive",
  confidence: "low",
  observedAt,
  source,
  lastPublishedAt: "2020-01-01",
  thresholdDays: 730,
} as const;

test("package maintenance requires an explicit completion or abandonment observation", () => {
  assert.equal(classifyPackageMaintenance([]), "unknown");
  assert.equal(classifyPackageMaintenance([silence, archive]), "unknown");
  assert.equal(classifyPackageMaintenance([finished, silence, archive]), "finished");
  assert.equal(classifyPackageMaintenance([registry]), "abandoned");
  assert.equal(classifyPackageMaintenance([ended]), "abandoned");
  assert.equal(classifyPackageMaintenance([finished, registry]), "unknown");
  assert.equal(classifyPackageMaintenance([ended, finished]), "unknown");
});

test("package maintenance uses the requested observation day inclusively", () => {
  assert.equal(classifyPackageMaintenance([finished], { asOf: "2026-12-27" }), "unknown");
  assert.equal(classifyPackageMaintenance([finished], { asOf: observedAt }), "finished");
  assert.equal(
    classifyPackageMaintenance([{ ...ended, observedAt: "2027-01-01" }, finished], { asOf: observedAt }),
    "finished",
  );
  assert.equal(classifyPackageMaintenance([{ ...registry, observedAt: "2026-02-30" }]), "unknown");
  assert.throws(() => classifyPackageMaintenance([], { asOf: "2026-02-30" }), { code: "invalid-date" });
});

test("measurement counts opposite-direction errors, abstentions and unclear labels separately", () => {
  const row = (label: "finished" | "abandoned" | "unknown", ...evidence: PackageMaintenanceEvidence[]) => ({
    label,
    evidence,
  });
  const result = measure(
    [
      row("finished", registry),
      row("finished"),
      row("abandoned", finished),
      row("abandoned", ended),
      row("unknown"),
      row("unknown", ended),
    ],
    observedAt,
  );
  assert.deepEqual(result, {
    matrix: {
      finished: { finished: 0, abandoned: 1, unknown: 1 },
      abandoned: { finished: 1, abandoned: 1, unknown: 0 },
      unknown: { finished: 0, abandoned: 1, unknown: 1 },
    },
    finishedAsAbandoned: { count: 1, total: 2, rate: 0.5 },
    abandonedAsFinished: { count: 1, total: 2, rate: 0.5 },
    abstainedOnKnown: { count: 1, total: 4, rate: 0.25 },
    classifiedWithoutClearLabel: { count: 1, total: 2, rate: 0.5 },
  });
  assert.equal(measure([], observedAt).finishedAsAbandoned.rate, null);
});

test("the published package maintenance report is reproducible from the hand-labelled sample", async () => {
  const [sample, result] = await Promise.all([readFile(SAMPLE_FILE, "utf8"), readFile(RESULT_FILE, "utf8")]);
  assert.equal(report(sample), result);
  const { items } = JSON.parse(sample);
  assert.equal(new Set(items.map((item: { purl: string }) => item.purl)).size, items.length);
  for (const item of items) {
    assert.ok(item.reason.length > 0);
    assert.equal(new URL(item.labelSource.url).protocol, "https:");
    if (item.label === "unknown") {
      assert.equal(classifyPackageMaintenance(item.evidence, { asOf: observedAt }), "unknown", item.purl);
    }
  }
});
