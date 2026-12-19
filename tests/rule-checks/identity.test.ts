import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import checkIdentity from "../../tools/rule-checks/identity.js";

const file = "registry/nodejs.json";
const check = (purl: string) => checkIdentity({ file, rule: { id: "demo.rule", purl }, before: undefined });

test("fails a stored rule that keeps the legacy key of an accepted canonical identity", () => {
  const { issues } = check("pkg:generic/nodejs");
  assert.equal(issues?.length, 1);
  assert.equal(issues?.[0]?.ruleId, "demo.rule");
  assert.match(issues?.[0]?.message ?? "", /pkg:github\/nodejs\/node/u);
  assert.equal(check("pkg:generic/python").issues?.length, 1);
});

test("accepts canonical keys and identities with no accepted canonical PURL", () => {
  assert.deepEqual(check("pkg:github/nodejs/node"), {});
  assert.deepEqual(check("pkg:npm/left-pad"), {});
  assert.deepEqual(check("pkg:generic/unreviewed-product"), {});
});

test("does not fail a managed-service identity listed with a reason in the remaining inventory", () => {
  const remaining = JSON.parse(readFileSync("metrics/purl/remaining.json", "utf8")).items as {
    purl: string;
    reasonClass: string;
  }[];
  const managed = remaining.find(({ reasonClass }) => reasonClass === "managed-service");
  assert.ok(managed);
  assert.deepEqual(check(managed.purl), {});
});

test("no stored registry rule is flagged", async () => {
  const { registryRules } = await import("../../tools/rules/rule-cases.js");
  for (const rule of await registryRules(process.cwd())) {
    assert.deepEqual(checkIdentity({ file, rule: rule as never, before: rule as never }), {}, rule.id);
  }
});

test("retained generic keys have fixed namespaces, case and query-only aliases", () => {
  for (const key of ["azure-aks", "google-gke", "kubernetes/extensions/Ingress", "ubuntu", "aws-rds/mysql"]) {
    assert.deepEqual(check("pkg:generic/" + key), {});
  }
  for (const key of [
    "azure-kubernetes-service",
    "google-kubernetes-engine",
    "kubernetes/extensions/ingress",
    "kubernetes/Ingress",
    "linux/ubuntu",
    "Ubuntu",
    "aws-rds/MySQL",
  ]) {
    assert.equal(check("pkg:generic/" + key).issues?.length, 1, key);
  }
});
