import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { createEbb } from "../../src/create.js";
import { registryV2Issues } from "../../src/registry.js";
import { npmDeprecationCoverage } from "../../tools/coverage/npm-deprecated.js";

async function json(path: string) {
  return JSON.parse(await readFile(path, "utf8"));
}

test("replays the archived npm review sample without treating it as the full ranking", async () => {
  const [sample, latest, versions, registry] = await Promise.all([
    json("metrics/coverage/npm-deprecated-review-sample.json"),
    json("importer-drafts/npm-ranked-latest-review-sample.json"),
    json("importer-drafts/npm-ranked-versions-review-sample.json"),
    json("registry/npm.json"),
  ]);
  assert.equal(sample.complete, false);
  assert.deepEqual(npmDeprecationCoverage(sample.selection, latest, versions, registry.rules), sample.coverage);
  assert.deepEqual([sample.coverage.selected, sample.coverage.covered, sample.coverage.coveredMajorRanges], [4, 1, 0]);
  const rules = [...latest.rules, ...versions.rules];
  assert.deepEqual(registryV2Issues({ schemaVersion: "ebb.registry.v2", ecosystem: "npm", rules }), []);
  for (const rule of rules) {
    assert.equal(rule.provenance.reviewer, "pending-review");
    assert.equal(rule.deadline, undefined);
    for (const source of rule.sources) {
      assert.equal(source.archiveUrl, sample.archiveReplayDigests[source.url]?.archiveUrl);
      assert.match(sample.archiveReplayDigests[source.url].replaySha256, /^[a-f0-9]{64}$/u);
    }
  }

  const draftClient = createEbb({ ecosystems: [rules] });
  assert.equal(draftClient.check("pkg:npm/glob", "7.2.3").status, "deprecated");
  assert.equal(draftClient.check("pkg:npm/glob", "12.0.0").status, "ok");
  assert.equal(draftClient.check("pkg:npm/rimraf", "3.0.2").status, "deprecated");
  assert.equal(draftClient.check("pkg:npm/rimraf", "6.1.4").status, "ok");
  const acorn = draftClient.check("pkg:npm/acorn-import-assertions", "1.9.0");
  assert.equal(acorn.status, "deprecated");
  assert.equal(acorn.matches[0]?.replacements?.[0]?.purl, "pkg:npm/acorn-import-attributes");
});
