import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { toolWorkspace } from "../tool-workspace.js";
import { measureEvidenceResolution, type Report, type EvidenceSampleCase } from "../../tools/precision/report.js";
import { resolveEvidence, type CompatibilityTable } from "../../src/compat.js";

test("offline audit records unavailable evidence and reuses the weekly sample", (t) => {
  const { read, write, run, cwd } = toolWorkspace(t);
  const registry = JSON.parse(readFileSync("registry/android.json", "utf8"));
  registry.rules = registry.rules.slice(0, 1);
  const rule = registry.rules[0];
  write("registry/android.json", JSON.stringify(registry));
  write(
    "tools/rule-checks/evidence.json",
    JSON.stringify({ captures: [{ url: rule.sources[0].url, sha256: "a".repeat(64), body: "no evidence" }] }),
  );
  const result = run("precision/report");
  assert.equal(result.status, 0, result.stderr);
  const [name] = readdirSync(cwd + "/metrics/precision");
  const report: Report = JSON.parse(read("metrics/precision/" + name));
  const group = report.groups.find((g) => g.ids.includes(rule.id));
  assert.deepEqual(group?.unverified, [rule.id]);
  assert.equal(group.precision, 0);
  write("tools/rule-checks/evidence.json", "invalid");
  assert.equal(run("precision/report").status, 0);

  write("tools/rule-checks/evidence.json", JSON.stringify({ captures: [] }));
  registry.rules.push({ ...rule, id: rule.id + ".later" });
  write("registry/android.json", JSON.stringify(registry));
  const refreshed = run("precision/report", "--refresh");
  assert.equal(refreshed.status, 0, refreshed.stderr);
  assert.deepEqual(readdirSync(cwd + "/metrics/precision"), [name]);
  const again: Report = JSON.parse(read("metrics/precision/" + name));
  assert.deepEqual(
    again.groups.map((g) => g.ids),
    report.groups.map((g) => g.ids),
  );
});

test("measures evidence resolution before and after on one frozen sample", () => {
  const tables = [
    JSON.parse(readFileSync("registry/tables/runtime-support.compat.json", "utf8")),
    JSON.parse(readFileSync("registry/tables/runtime-support-declared.compat.json", "utf8")),
  ] as CompatibilityTable[];
  const { cases } = JSON.parse(readFileSync("tests/evidence-resolution/sample.json", "utf8")) as {
    cases: EvidenceSampleCase[];
  };
  const results = measureEvidenceResolution(tables, cases);
  assert.deepEqual(
    results.map(({ source, before, after }) => ({ source, before, after })),
    [
      {
        source: "django-install-faq",
        before: { confirmations: 2, disagreements: 1, unverified: 1 },
        after: { confirmations: 3, disagreements: 0, unverified: 1 },
      },
      {
        source: "django-pypi-declared",
        before: { confirmations: 0, disagreements: 1, unverified: 0 },
        after: { confirmations: 1, disagreements: 0, unverified: 0 },
      },
      {
        source: "npm-engines",
        before: { confirmations: 0, disagreements: 1, unverified: 0 },
        after: { confirmations: 1, disagreements: 0, unverified: 0 },
      },
    ],
  );
  assert.deepEqual(measureEvidenceResolution(tables, cases), results);
  const counterexample = resolveEvidence(tables, {
    subject: "pkg:pypi/django",
    version: "3.2.25",
    runtime: "pkg:generic/python",
    runtimeVersion: "3.14",
    evidence: "documented",
  });
  assert.equal(counterexample.status, "unknown");
  assert.match(counterexample.reason, /installability metadata does not establish documented support/);
  assert.ok(counterexample.rejected.some((claim) => claim.disposition === "filtered"));
});
