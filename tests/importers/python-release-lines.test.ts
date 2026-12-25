import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import type { RegistryV2 } from "../../src/registry.js";
import { pythonReleaseLines } from "../../tools/importers/python-release-lines.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";

test("python-release-lines drafts the bundled claims from the recorded policies", async () => {
  const recording = await readRecording("tests/importers/recordings/python-release-lines.json");
  const { rules } = await pythonReleaseLines.import(replayContext(recording));
  const registry = JSON.parse(await readFile("registry/python.json", "utf8")) as RegistryV2;
  const claim = ({ id, purl, vers, event, deadline }: (typeof rules)[number]) => ({ id, purl, vers, event, deadline });
  const bundled = registry.rules.filter((rule) => rule.provenance.importer === pythonReleaseLines.id);
  const byId = (a: { id: string }, b: { id: string }) => a.id.localeCompare(b.id);
  assert.deepEqual(rules.map(claim).sort(byId), bundled.map(claim).sort(byId));
});
