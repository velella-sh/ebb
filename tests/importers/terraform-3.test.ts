import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { createEbb } from "../../src/create.js";
import { purlIdentity } from "../../src/purl.js";
import { hasArchiveReference } from "../../tools/sources/archive-reference.js";
import { terraformDeprecationCoverage } from "../../tools/coverage/terraform-deprecations.js";
import { runImporter } from "../../tools/importers/run.js";
import { terraformBlockPurl, terraformSchemaImporter } from "../../tools/importers/terraform-3.js";
import type { ProviderSnapshot } from "../../tools/importers/terraform-schema.js";
import type { DraftRegistry } from "../../tools/importers/types.js";
import { confidenceIssues } from "../../tools/rule-checks/confidence.js";

const offline = {
  now: new Date("2026-12-05"),
  async fetchText(): Promise<string> {
    throw new Error("The importer must use pinned documents and local snapshots.");
  },
};

test("bounds provider drafts, distinguishes resource kinds, and withholds contradicted evidence", async () => {
  const snapshot = JSON.parse(
    await readFile("tests/fixtures/terraform-schema/aws-6.0.0.extract.json", "utf8"),
  ) as ProviderSnapshot;
  const draft = await runImporter(terraformSchemaImporter([snapshot]), offline);
  assert.equal(draft.rules.length, 3);
  assert.equal(draft.notes.length, 2);
  assert.equal(new Set(draft.rules.map(({ purl }) => purlIdentity(purl))).size, 3);
  assert.equal(draft.rules.find(({ event }) => event === "removed")?.vers, "vers:semver/6.0.0");
  assert.ok(draft.rules.every(({ provenance }) => provenance.reviewer === "ebb-importer"));

  const contradictory: ProviderSnapshot = {
    ...snapshot,
    data_source_schemas: {
      ...snapshot.data_source_schemas,
      aws_s3_bucket_object: { attributes: {} },
    },
  };
  const withheld = await runImporter(terraformSchemaImporter([contradictory]), offline);
  assert.ok(withheld.notes.some((note) => note.includes("/data-source/aws_s3_bucket_object")));
  assert.ok(withheld.rules.every(({ purl }) => !purl.includes("/data-source/")));
  const report = terraformDeprecationCoverage([snapshot], [], draft.rules).aws!;
  assert.equal(report.pendingReview.length, 3);
  assert.equal(report.totals.resource_schemas?.covered, 0);
});

test("rehearses the five archived draft identities on both sides of their provider ranges", async () => {
  const draft = JSON.parse(await readFile("tests/fixtures/importer-reviews/terraform-3.json", "utf8")) as DraftRegistry;
  const instance = createEbb({ ecosystems: [draft.rules] });
  const cases = [
    [
      "aws",
      "resource_schemas",
      "aws_s3_bucket_object",
      undefined,
      "5.100.0",
      "3.75.0",
      "6.76.0",
      "deprecated",
      "aws_s3_object",
    ],
    [
      "aws",
      "data_source_schemas",
      "aws_s3_bucket_object",
      undefined,
      "5.100.0",
      "3.75.0",
      "6.76.0",
      "deprecated",
      "aws_s3_object",
    ],
    [
      "aws",
      "resource_schemas",
      "aws_api_gateway_deployment",
      "invoke_url",
      "6.0.0",
      "5.100.0",
      "6.76.0",
      "removed",
      "aws_api_gateway_stage",
    ],
    [
      "azurerm",
      "resource_schemas",
      "azurerm_graph_account",
      undefined,
      "4.81.0",
      "3.117.1",
      "5.17.0",
      "removed",
      "azurerm_graph_services_account",
    ],
    [
      "google",
      "resource_schemas",
      "google_beyondcorp_application",
      undefined,
      "7.46.2",
      "6.50.0",
      "8.13.0",
      "removed",
      "google_beyondcorp_security_gateway_application",
    ],
  ] as const;
  assert.equal(draft.rules.length, cases.length);
  for (const [provider, kind, name, attribute, affected, before, beyond, event, replacement] of cases) {
    const purl = terraformBlockPurl(provider, kind, name, attribute);
    const rule = draft.rules.find((item) => item.purl === purl)!;
    assert.equal(rule.event, event);
    assert.equal(rule.replacements?.[0]?.purl, terraformBlockPurl(provider, kind, replacement));
    assert.match(
      confidenceIssues("tests/fixtures/importer-reviews/terraform-3.json", rule, true)[0]?.message ?? "",
      /tentative/,
    );
    assert.ok(rule.sources.every((source) => hasArchiveReference(source.archiveUrl, source.archivedAt)));
    assert.equal(instance.rulesFor(purl).length, 1);
    assert.ok("matches" in instance.check(purl, affected) && instance.check(purl, affected).matches.length === 1);
    assert.equal(instance.check(purl, before).matches.length, 0);
    assert.equal(instance.check(purl, beyond).matches.length, 0);
  }
  assert.equal(instance.rulesFor("pkg:generic/terraform").length, 0);
});
