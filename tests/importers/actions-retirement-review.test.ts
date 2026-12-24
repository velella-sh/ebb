import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { createEbb } from "../../src/create.js";
import { validateRegistryV2 } from "../../src/registry.js";
import { hasArchiveReference, matchesCaptureSource } from "../../tools/sources/archive-reference.js";
import { DRAFT_REVIEWER, type DraftRegistry } from "../../tools/importers/types.js";

test("verified retirement samples remain pending while their evidence and exact matching are replayable", async () => {
  const drafts = await Promise.all(
    ["actions-archived", "runner-images"].map(
      async (name) =>
        JSON.parse(
          await readFile(`tests/fixtures/importer-reviews/${name}-review-sample.json`, "utf8"),
        ) as DraftRegistry,
    ),
  );
  const registry = validateRegistryV2({
    schemaVersion: "ebb.registry.v2",
    ecosystem: "github-actions",
    rules: drafts.flatMap(({ rules }) => rules),
  });
  assert.equal(drafts[0]!.rules.length, 40);
  assert.equal(drafts[1]!.rules.length, 13);
  assert.equal(drafts[0]!.rules.filter(({ replacements }) => replacements?.length).length, 4);
  const supportingRunnerSources = new Set([
    "https://github.com/actions/runner-images/issues/6002#issuecomment-1494311734",
    "https://github.com/actions/runner-images/issues/10097",
    "https://github.com/actions/runner-images/issues/10097#issuecomment-2210754157",
    "https://github.com/casacore/python-casacore/pull/271",
  ]);
  for (const rule of registry.rules) {
    assert.equal(rule.provenance.reviewer, DRAFT_REVIEWER);
    assert.ok(rule.sources.some(({ archiveUrl, archivedAt }) => hasArchiveReference(archiveUrl, archivedAt)));
    for (const { url, archiveUrl, archivedAt } of rule.sources) {
      if (!archiveUrl) {
        const repository = rule.purl.replace(/^pkg:github\//u, "");
        assert.ok(
          url === `https://api.github.com/repos/${repository}` ||
            (rule.replacements?.length && url === `https://github.com/${repository}#readme`) ||
            supportingRunnerSources.has(url),
          url,
        );
        continue;
      }
      assert.ok(hasArchiveReference(archiveUrl, archivedAt), url);
      const replayed = archiveUrl.match(/\/web\/\d{14}\/(https:\/\/.+)$/u)?.[1];
      assert.ok(replayed && matchesCaptureSource(new URL(url), new URL(replayed)), url);
    }
  }

  const client = createEbb({ ecosystems: [registry], asOf: "2026-12-05" });
  for (const { purl } of drafts[0]!.rules) {
    assert.equal(client.check(purl, "1.0.0").status, "end-of-life", purl);
    assert.equal(client.rulesFor(purl)[0]?.noDeadline?.reason, "vendor-gives-no-date", purl);
  }
  assert.equal(client.check("pkg:github/actions/checkout", "6.0.0").status, "no-data");
  assert.equal(client.rulesFor("pkg:generic/github-runner/ubuntu-18.04")[0]?.deadline, "2023-04-03");
  assert.equal(client.rulesFor("pkg:generic/github-runner/macos-11")[0]?.deadline, "2024-06-28");
  assert.equal(client.check("pkg:generic/github-runner/ubuntu-20.04", "1").status, "removed");
  assert.equal(client.check("pkg:generic/github-runner/ubuntu-22.04", "1").status, "scheduled");
  assert.equal(client.check("pkg:generic/github-runner/ubuntu-24.04", "1").status, "no-data");
  assert.equal(client.rulesFor("pkg:generic/github-runner/macos-13")[0]?.deadline, "2025-12-08");
  assert.equal(client.rulesFor("pkg:generic/github-runner/macos-13-large").length, 0);
});
