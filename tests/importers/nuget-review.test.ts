import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { validateRegistryV2 } from "../../src/registry.js";
import { parseVers, versContains } from "../../src/vers.js";
import { hasArchiveReference, matchesCaptureSource } from "../../tools/sources/archive-reference.js";
import { DRAFT_REVIEWER } from "../../tools/importers/types.js";

test("the published NuGet rules agree with the original review sample", async () => {
  const { ecosystem, rules } = JSON.parse(
    await readFile("tests/fixtures/importer-reviews/dotnet-2-ranked-review-sample.json", "utf8"),
  );
  const registry = validateRegistryV2({ schemaVersion: "ebb.registry.v2", ecosystem, rules });
  assert.equal(registry.rules.length, 9);
  const shipped = validateRegistryV2(await readFile("registry/dotnet.json", "utf8"));
  for (const rule of registry.rules) {
    assert.equal(rule.provenance.reviewer, DRAFT_REVIEWER);
    const published = shipped.rules.find(({ id }) => id === rule.id);
    assert.ok(published, rule.id);
    for (const field of ["purl", "vers", "event"] as const) {
      assert.deepEqual(published[field], rule[field], `${rule.id} ${field}`);
    }
    // Two older reviews retain their wording because replay would change public confidence.
    const retained = ["pkg:nuget/Elasticsearch.Net", "pkg:nuget/FluentValidation.AspNetCore"].includes(rule.purl);
    const expected = retained
      ? rule.summary
      : rule.summary
          .replace(
            /^(NuGet marks (\d+) listed stable )version\(s\)/,
            (_text, prefix, count) => prefix + (count === "1" ? "version" : "versions"),
          )
          .replace("as deprecated (reasons: Legacy).", "as deprecated (reason: Legacy).");
    assert.equal(published.summary, expected, rule.id);
    for (const alternate of rule.replacements ?? []) {
      const target = published.replacements?.find(
        ({ purl, kind }) => purl === alternate.purl && kind === alternate.kind,
      );
      assert.ok(target, alternate.purl);
      if (target.vers !== alternate.vers) {
        const { constraints } = parseVers(target.vers!);
        assert.equal(constraints.length, 1);
        assert.equal(constraints[0]?.comparator, "=");
        assert.ok(versContains(alternate.vers ?? "vers:nuget/*", constraints[0]!.version));
      }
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
