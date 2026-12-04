import assert from "node:assert/strict";
import { test } from "node:test";
import { createEbb, rulesFor } from "../../src/index.js";

test("legacy lookups reach migrated keys and exact stored keys have precedence", () => {
  const legacy = "pkg:generic/python";
  const canonical = "pkg:github/python/cpython";
  const version = "3.10.19";
  const legacyRule = rulesFor(legacy).find(({ id }) => id === "python.runtime.eol-3.10-and-older");
  assert.ok(legacyRule);
  const canonicalRule = { ...legacyRule, purl: canonical };
  const migrated = createEbb({ ecosystems: [[canonicalRule]] });
  const result = migrated.check(legacy, version);
  assert.equal(result.matches[0]?.ruleId, legacyRule.id);
  assert.equal(result.matches[0]?.matchedVia, "alias");
  assert.deepEqual(migrated.rulesFor(legacy), migrated.rulesFor(canonical));
  assert.equal(migrated.check(canonical, version).matches[0]?.matchedVia, undefined);

  const mixed = createEbb({ ecosystems: [[legacyRule, { ...canonicalRule, id: "python.canonical-only" }]] });
  assert.equal(mixed.check(legacy, version).matches[0]?.ruleId, legacyRule.id);
  assert.equal(mixed.check(canonical, version).matches[0]?.ruleId, "python.canonical-only");
  assert.deepEqual(mixed.rulesFor(legacy), [legacyRule]);
});
