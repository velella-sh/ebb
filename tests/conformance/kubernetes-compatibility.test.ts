import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { checkProducer } from "../../src/conformance/producer.js";
import {
  createCompatibilityReader,
  type CompatibilityTable,
  type KubernetesCompatibilityQuery,
  type KubernetesCompatibilityResult,
} from "../../src/compat.js";
import { standaloneValidators } from "../../src/validate/issues.js";

const directory = "tests/conformance/kubernetes-compatibility";
const cases = JSON.parse(await readFile(`${directory}/cases.json`, "utf8")) as {
  tables: CompatibilityTable[];
  valid: KubernetesCompatibilityQuery;
  outOfRange: KubernetesCompatibilityQuery;
  rollingUpgrade: KubernetesCompatibilityQuery;
  rollingKubeletTooNew: KubernetesCompatibilityQuery;
  rollingKubectlTooNew: KubernetesCompatibilityQuery;
  unlisted: KubernetesCompatibilityQuery;
  reverseSkew: KubernetesCompatibilityQuery;
  missingComponent: KubernetesCompatibilityQuery;
  prerelease: KubernetesCompatibilityQuery;
};

test("standalone schema validator accepts the positive vector and rejects the negative vector", async () => {
  const schema = JSON.parse(await readFile("schemas/kubernetes-compatibility.v1.schema.json", "utf8"));
  const validate = new Ajv2020({ allErrors: true }).compile(schema);
  const positive = JSON.parse(await readFile(`${directory}/positive.json`, "utf8"));
  const negative = JSON.parse(await readFile(`${directory}/negative.json`, "utf8"));
  assert.equal(validate(positive), true, JSON.stringify(validate.errors));
  assert.equal(validate(negative), false);
  const standalone = await standaloneValidators();
  assert.equal(standalone.validateKubernetesCompatibility(positive), true);
  assert.equal(standalone.validateKubernetesCompatibility(negative), false);
  const producer = await checkProducer(negative, "2026-12-22");
  assert.ok(producer.length > 0);
});

test("directional skew, the boundary and a mixed control plane are evaluated from the supplied rows", () => {
  const reader = createCompatibilityReader(cases.tables);
  const ask = (reader.supports as (query: KubernetesCompatibilityQuery) => KubernetesCompatibilityResult).bind(reader);
  const valid = ask(cases.valid);
  assert.equal(valid.status, "supported");
  assert.deepEqual(valid.acceptedRowIds, ["api-1.38"]);
  assert.equal(valid.apiServerSkew.status, "matched");
  assert.equal(
    valid.intersections.every(({ status }) => status === "matched"),
    true,
  );

  const outOfRange = ask(cases.outOfRange);
  assert.equal(outOfRange.status, "not-supported");
  assert.deepEqual(outOfRange.acceptedRowIds, []);
  assert.equal(
    outOfRange.intersections.some(({ purl, status }) => purl === "pkg:generic/kubelet" && status === "mismatched"),
    true,
  );

  const rolling = ask(cases.rollingUpgrade);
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
  assert.equal(ask(cases.rollingKubeletTooNew).status, "not-supported");
  assert.equal(ask(cases.rollingKubectlTooNew).status, "not-supported");

  assert.equal(ask(cases.unlisted).status, "unknown");
  assert.equal(ask(cases.reverseSkew).status, "not-supported");
  assert.equal(ask(cases.missingComponent).status, "unknown");
  assert.equal(ask(cases.prerelease).status, "unknown");
});

test("shared kubernetes-compatibility fields agree in TypeScript, Go and Python readers", () => {
  const ts = execFileSync(process.execPath, [`${directory}/reader.mjs`], { encoding: "utf8" });
  const go = execFileSync("go", ["run", `${directory}/reader.go`, directory], { encoding: "utf8" });
  const python = execFileSync("python3", [`${directory}/reader.py`, directory], { encoding: "utf8" });
  assert.match(ts, /^ok kubernetes-compatibility typescript/m);
  assert.match(go, /^ok kubernetes-compatibility go/m);
  assert.match(python, /^ok kubernetes-compatibility python/m);
});
