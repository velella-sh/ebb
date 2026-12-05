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

test("replays a compact AzureRM registry-schema artifact without promoting flags to first deprecations", async () => {
  const { readFile } = await import("node:fs/promises");
  const { providers } = JSON.parse(await readFile("tools/importers/terraform-providers.json", "utf8"));
  const azure = JSON.parse(
    await readFile("tests/fixtures/terraform-schema/azurerm-4.81.0.extract.json", "utf8"),
  ) as ProviderSnapshot;
  assert.equal(azure.sha256, providers.azurerm[azure.version]);
  const entries = schemaFindings([azure]);
  assert.equal(entries.length, 4);
  assert.ok(entries.every((entry) => entry.event === "deprecated" && !entry.previousVersion));
  assert.ok(entries.some((entry) => entry.attribute === "customer_managed_key.managed_hsm_key_id"));
  const report = terraformDeprecationCoverage([azure], []).azurerm!;
  assert.deepEqual(report.totals.resource_schemas, { deprecated: 2, removed: 0, covered: 0 });
  assert.deepEqual(report.totals.data_source_schemas, { deprecated: 1, removed: 0, covered: 0 });
  assert.equal(report.deprecatedAttributes, 1);
});

test("replays the official AWS major boundary, with independent resource and data-source observations", async () => {
  const { readFile } = await import("node:fs/promises");
  const snapshots = await Promise.all(
    ["5.100.0", "6.0.0"].map(
      async (version) =>
        JSON.parse(
          await readFile(`tests/fixtures/terraform-schema/aws-${version}.extract.json`, "utf8"),
        ) as ProviderSnapshot,
    ),
  );
  const findings = schemaFindings(snapshots);
  assert.deepEqual(
    findings
      .filter((row) => row.name === "aws_s3_bucket_object" && !row.attribute)
      .map(({ kind, event, version }) => [kind, event, version]),
    [
      ["resource_schemas", "deprecated", "5.100.0"],
      ["data_source_schemas", "deprecated", "5.100.0"],
    ],
  );
  assert.ok(
    findings.some(
      (row) => row.event === "removed" && row.version === "6.0.0" && row.name === "aws_opsworks_application",
    ),
  );
  assert.ok(
    findings.some(
      (row) =>
        row.event === "removed" &&
        row.version === "6.0.0" &&
        row.name === "aws_api_gateway_deployment" &&
        row.attribute === "invoke_url",
    ),
  );
});
