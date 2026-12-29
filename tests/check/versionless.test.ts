import assert from "node:assert/strict";
import { test } from "node:test";
import { check, createEbb, type CheckResult } from "../../src/index.js";
import { VersError } from "../../src/vers.js";

const request = "pkg:npm/request";
const checkout = "pkg:github/actions/checkout";
const unknown = "pkg:npm/ebb-versionless-test-unknown";
const scoped = createEbb({ ecosystems: ["npm", "github-actions"] });

for (const [label, evaluate] of [
  ["root", check],
  ["scoped", scoped.check],
] as const) {
  test(`${label} checks the embedded version unless an explicit version overrides it`, () => {
    const explicit: CheckResult = evaluate(checkout, "4.0.0");
    assert.equal(explicit.matches[0]?.ruleId, "github-actions.checkout.node20");
    assert.deepEqual(evaluate(`${checkout}@4.0.0`), explicit);
    assert.deepEqual(evaluate(`${checkout}@4.0.0`, "5.0.0"), evaluate(checkout, "5.0.0"));
    assert.equal(evaluate(`${checkout}@4.0.0`, "5.0.0").status, "ok");
    assert.throws(() => evaluate(`${checkout}@4.0.0`, ""), VersError);
  });

  test(`${label} distinguishes all-version matches, version dependence, and no data`, () => {
    const all = evaluate(request, undefined, { asOf: "2020-02-01" });
    assert.equal(all.version, null);
    assert.equal(all.status, "deprecated");
    assert.equal(all.matches[0]?.ruleId, "npm.package.request.deprecated");
    assert.equal(all.matches[0]?.daysLeft, 10);
    assert.deepEqual(evaluate(checkout), {
      status: "version-dependent",
      version: null,
      matches: [],
      candidateRuleIds: [
        "github-actions.checkout.node20",
        "github-actions.checkout.node12",
        "github-actions.checkout.node16",
      ],
    });
    assert.deepEqual(evaluate(unknown), { status: "no-data", version: null, matches: [] });
  });
}

test("the scoped instance considers only the selected rules and uses its default reference day", () => {
  const instance = createEbb({ ecosystems: ["npm"], asOf: "2020-02-01" });
  assert.equal(instance.check(request).matches[0]?.daysLeft, 10);
  assert.deepEqual(instance.check(checkout), { status: "no-data", version: null, matches: [], asOf: "2020-02-01" });
});

test("a missing version confirms only universal component rules", () => {
  const [deprecated] = scoped.rulesFor(request);
  assert.ok(deprecated);
  const rawRule = structuredClone(deprecated);
  const instance = createEbb({
    ecosystems: [
      [
        rawRule,
        { ...rawRule, id: "fixture.removed-version", event: "removed", vers: "vers:npm/<2.0.0" },
        { ...rawRule, id: "fixture.removed-usage", event: "removed", usageScope: "source" },
      ],
    ],
  });
  assert.deepEqual(
    instance.check(request).matches.map((match) => match.ruleId),
    [deprecated.id],
  );
  assert.equal(instance.check(request, "1.0.0").status, "removed");
});
