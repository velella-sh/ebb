import assert from "node:assert/strict";
import { test } from "node:test";
import { terraformDeprecationCoverage } from "../../tools/coverage/terraform-deprecations.js";
import { schemaFindings } from "../../tools/importers/terraform-schema-diff.js";
import type { ProviderSnapshot } from "../../tools/importers/terraform-schema.js";

function snapshot(version: string, resource_schemas: ProviderSnapshot["resource_schemas"]): ProviderSnapshot {
  return { provider: "aws", version, sha256: "1".repeat(64), resource_schemas, data_source_schemas: {} };
}

const snapshots = [
  snapshot("6.1.0", { found: { deprecated: true, attributes: { keep: { deprecated: true } } } }),
  snapshot("5.100.0", { found: { attributes: { gone: {}, keep: {} } }, vanished: { attributes: {} } }),
  snapshot("6.0.0", {
    found: { deprecated: true, description: "See migration.", attributes: { keep: { deprecated: true } } },
    later: { attributes: {} },
  }),
];

test("deduplicates observed flags and reports removals only at adjacent major boundaries", () => {
  const events = schemaFindings(snapshots);
  assert.deepEqual(
    events.map(({ name, attribute, event, version, previousVersion }) => [
      name,
      attribute,
      event,
      version,
      previousVersion,
    ]),
    [
      ["found", undefined, "deprecated", "6.0.0", "5.100.0"],
      ["found", "keep", "deprecated", "6.0.0", "5.100.0"],
      ["found", "gone", "removed", "6.0.0", "5.100.0"],
      ["vanished", undefined, "removed", "6.0.0", "5.100.0"],
    ],
  );
  assert.throws(() => schemaFindings([...snapshots, snapshots[0]!]), /Duplicate/);
});

test("coverage separates attributes from reviewed resource rules and explains uncovered rows", () => {
  const actual = terraformDeprecationCoverage(snapshots, [
    { provider: "aws", kind: "resource_schemas", name: "vanished", event: "removed", ruleId: "test" },
  ]).aws!;
  assert.deepEqual(actual.totals.resource_schemas, { deprecated: 1, removed: 1, covered: 1 });
  assert.equal(actual.deprecatedAttributes, 1);
  assert.equal(actual.removedAttributes, 1);
  assert.ok(actual.findings[0] && "reason" in actual.findings[0]);
  assert.match(actual.findings[0].reason, /First deprecated provider version/);
  assert.ok(actual.findings[1] && "ruleId" in actual.findings[1]);
  assert.equal(actual.findings[1].ruleId, "test");
});
