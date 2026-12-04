import assert from "node:assert/strict";
import { test } from "node:test";
import { asOf, check, rulesFor } from "../../src/index.js";
import { createEbb } from "../../src/create.js";
import { check as browserCheck } from "../../src/browser.js";
import { registryV2Issues } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";

test("upgrade rules are available to scanners and excluded from component verdicts", () => {
  for (const [purl, target, ruleId, matcher, event] of [
    ["pkg:generic/java", "17.0.0", "java.api.nashorn.removed", "import", "removed"],
    ["pkg:generic/golang", "1.27.0", "go.api.io-ioutil.deprecated", "import", "deprecated"],
    ["pkg:generic/golang", "1.27.0", "go.godebug.asynctimerchan.removed", "config-key", "removed"],
    ["pkg:generic/dotnet", "8.0.0", "dotnet.api.binaryformatter.deprecated", "call", "deprecated"],
    ["pkg:generic/dotnet", "10.0.0", "dotnet.api.binaryformatter.removed", "call", "removed"],
  ] as const) {
    const rule = rulesFor(purl).find(({ id }) => id === ruleId);
    assert.ok(rule, ruleId);
    assert.ok(versContains(rule.vers, target), ruleId);
    assert.equal(rule.event, event);
    assert.equal(rule.usage?.[0]?.kind, matcher);
    const copy = { ...rule, usage: [] };
    assert.match(
      registryV2Issues({ schemaVersion: "ebb.registry.v2", ecosystem: rule.ecosystem, rules: [copy] }).join("\n"),
      /requires a usage matcher/,
    );
    const scoped = createEbb({ ecosystems: [[rule]] });
    assert.deepEqual(scoped.rulesFor(purl), [rule]);
    for (const verdict of [
      check(purl, target),
      browserCheck(purl, target),
      scoped.check(purl, target),
      asOf(rule.provenance.observedAt, { rules: [rule] }).check(purl, target),
    ]) {
      assert.ok(
        verdict.matches.every(({ ruleId: matched }) => matched !== ruleId),
        ruleId,
      );
    }
  }
  assert.equal(check("pkg:generic/golang", "1.25.0").status, "unsupported");
});

test("the Nashorn source rule names its standalone Maven successor", () => {
  const rule = rulesFor("pkg:generic/java").find(({ id }) => id === "java.api.nashorn.removed");
  assert.ok(rule);
  const [target] = rule.replacements ?? [];
  assert.equal(target?.purl, "pkg:maven/org.openjdk.nashorn/nashorn-core");
  assert.equal(target?.kind, "successor");
  assert.equal(target?.vers, "vers:maven/15.7");
  assert.match(target?.note ?? "", /Java 11\+.*org\.openjdk\.nashorn.*Security Manager/u);
});
