import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { validateRegistryV2 } from "../../src/registry.js";
import { versContains } from "../../src/vers.js";
import { hasArchiveReference, matchesCaptureSource } from "../../tools/archive-reference.js";
import { PENDING_REVIEWER } from "../../tools/importers/types.js";

test("the ranked NuGet review sample keeps exact ranges and verified snapshot identities pending review", async () => {
  const { ecosystem, rules } = JSON.parse(await readFile("importer-drafts/dotnet-2-ranked-review-sample.json", "utf8"));
  const registry = validateRegistryV2({ schemaVersion: "ebb.registry.v2", ecosystem, rules });
  assert.equal(registry.rules.length, 9);
  const shipped = validateRegistryV2(await readFile("registry/dotnet.json", "utf8"));
  for (const rule of registry.rules) {
    assert.equal(rule.provenance.reviewer, PENDING_REVIEWER);
    const published = shipped.rules.find(({ id }) => id === rule.id);
    assert.ok(published, rule.id);
    for (const field of ["purl", "vers", "event", "summary", "replacements"] as const) {
      assert.deepEqual(published[field], rule[field], `${rule.id} ${field}`);
    }
    for (const source of rule.sources) {
      if (!source.archiveUrl) continue;
      assert.ok(hasArchiveReference(source.archiveUrl, source.archivedAt));
      const original = new URL(source.archiveUrl.replace(/^https:\/\/web\.archive\.org\/web\/\d{14}id_\//u, ""));
      assert.ok(matchesCaptureSource(new URL(source.url), original));
    }
  }

  const nest = registry.rules.find(({ purl }) => purl === "pkg:nuget/NEST")!;
  assert.ok(versContains(nest.vers, "7.17.5"));
  assert.ok(!versContains(nest.vers, "7.17.4"));
  assert.equal(nest.replacements?.[0]?.purl, "pkg:nuget/Elastic.Clients.Elasticsearch");
  assert.equal(nest.sources.filter(({ archiveUrl }) => archiveUrl).length, 3);
});
