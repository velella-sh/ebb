import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import type { RegistryV2 } from "../../src/registry.js";
import type { Capture } from "../../tools/rule-checks/machine/claim.js";
import { readGateEvidence } from "../../tools/rule-checks/machine/recording.js";
import { vendorClaim } from "../../tools/rule-checks/machine/vendor.js";

const registry = JSON.parse(await readFile("registry/python.json", "utf8")) as RegistryV2;
const record = JSON.parse(await readFile("metrics/coverage/python-release-lines.json", "utf8")) as {
  products: {
    purl: string;
    policy: { status: string; url: string };
    lines: { line: string; status: string; ruleId?: string }[];
  }[];
};

test("every recorded Python release line has a rule or a recorded reason", () => {
  const rules = new Map(registry.rules.map((rule) => [rule.id, rule]));
  for (const { purl, policy, lines } of record.products) {
    assert.match(policy.url, /^https:/u);
    for (const { line, status, ruleId } of lines) {
      if (status === "ended") assert.equal(rules.get(ruleId!)?.purl, purl, `${purl} ${line}`);
      else assert.ok(["supported", "ending", "no-official-policy", "unclear-source"].includes(status), line);
      if (policy.status === "no-official-policy") assert.equal(status, "no-official-policy");
    }
  }
});

test("Wagtail and Celery claims reject a date or line their policy does not state", async () => {
  const { captures } = await readGateEvidence(".");
  const byUrl = new Map<string, Capture>(captures.map((capture) => [capture.url, capture]));
  const claim = (id: string, change = {}) =>
    vendorClaim({ ...registry.rules.find((rule) => rule.id === id)!, ...change }, {}, byUrl);
  const wagtail = "python.package.wagtail-6.4.end-of-support";
  assert.equal(claim(wagtail).date, true);
  assert.equal(claim(wagtail, { deadline: "2025-08-05" }).date, false);
  assert.ok(claim(wagtail, { vers: "vers:pypi/>=9.9|<9.10" }).reason);
  const celery = "python.package.celery-5.3.end-of-support";
  assert.ok(claim(celery).location);
  assert.ok(claim(celery, { vers: "vers:pypi/>=5.4|<5.5" }).reason);
});
