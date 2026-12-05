import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { createEbb } from "../../src/create.js";
import { validateRegistryV2 } from "../../src/registry.js";
import { hasArchiveReference, matchesCaptureSource } from "../../tools/archive-reference.js";
import { PENDING_REVIEWER, type DraftRegistry } from "../../tools/importers/types.js";

test("verified retirement samples remain pending while their evidence and exact matching are replayable", async () => {
  const drafts = await Promise.all(
    ["actions-archived", "runner-images"].map(
      async (name) => JSON.parse(await readFile(`importer-drafts/${name}-review-sample.json`, "utf8")) as DraftRegistry,
    ),
  );
  const registry = validateRegistryV2({
    schemaVersion: "ebb.registry.v2",
    ecosystem: "github-actions",
    rules: drafts.flatMap(({ rules }) => rules),
  });
  assert.equal(drafts[0]!.rules.length, 3);
  assert.equal(drafts[1]!.rules.length, 11);
  for (const rule of registry.rules) {
    assert.equal(rule.provenance.reviewer, PENDING_REVIEWER);
    assert.ok(rule.sources.some(({ archiveUrl, archivedAt }) => hasArchiveReference(archiveUrl, archivedAt)));
    for (const { url, archiveUrl, archivedAt } of rule.sources) {
      if (!archiveUrl) {
        assert.match(url, /^https:\/\/api\.github\.com\/repos\//);
        continue;
      }
      assert.ok(hasArchiveReference(archiveUrl, archivedAt), url);
      const replayed = archiveUrl.match(/\/web\/\d{14}\/(https:\/\/.+)$/u)?.[1];
      assert.ok(replayed && matchesCaptureSource(new URL(url), new URL(replayed)), url);
    }
  }

  const client = createEbb({ ecosystems: [registry], asOf: "2026-12-05" });
  assert.equal(client.check("pkg:github/actions-rs/toolchain", "1.0.0").status, "end-of-life");
  assert.equal(client.check("pkg:generic/github-runner/ubuntu-20.04", "1").status, "removed");
  assert.equal(client.check("pkg:generic/github-runner/ubuntu-22.04", "1").status, "scheduled");
  assert.equal(client.check("pkg:generic/github-runner/ubuntu-24.04", "1").status, "ok");
  assert.equal(client.rulesFor("pkg:generic/github-runner/macos-13")[0]?.deadline, "2025-12-08");
  assert.equal(client.rulesFor("pkg:generic/github-runner/macos-13-large").length, 0);
});
