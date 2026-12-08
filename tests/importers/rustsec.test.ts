import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { recordingContext } from "../../tools/importers/recording.js";
import { runImporter } from "../../tools/importers/run.js";
import { rustSecImporter } from "../../tools/importers/rustsec.js";
import { matchingClaimReferences, registryClaim } from "../../tools/rule-checks/machine/claim.js";

test("the RustSec importer records the exact response, digest and advisory ID pointer", async () => {
  const body = await readFile("tests/fixtures/rule-gates/RUSTSEC-2020-0036.json", "utf8");
  const recorder = recordingContext({ now: new Date("2026-12-07T12:00:00Z"), fetchText: async () => body });
  const result = await runImporter(rustSecImporter, recorder.context);
  const [rule] = result.rules;
  assert.ok(rule);
  assert.equal(rule.purl, "pkg:cargo/failure");
  const { recordedAt, responses } = recorder.recording(rustSecImporter.id);
  const [response] = responses;
  assert.equal(response?.url, rule.sources[0]?.url);
  assert.equal(response?.sha256, createHash("sha256").update(body).digest("hex"));
  assert.deepEqual(response?.claimPointers, ["/id"]);
  const captures = new Map([[response!.url, { url: response!.url, body, sha256: response!.sha256!, at: recordedAt }]]);
  const references = matchingClaimReferences(rule, captures);
  assert.equal(references[0]?.pointer, "/id");
  assert.equal(registryClaim(rule, references, captures).packageWide, true);

  const changed = await runImporter(rustSecImporter, {
    now: new Date("2026-12-07T12:00:00Z"),
    fetchText: async () => body.replace('"unmaintained"', '"unsound"'),
  });
  assert.deepEqual(changed.rules, []);
});
