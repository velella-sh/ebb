import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { scanCheckpoint } from "../../../tools/importers/kit/checkpoint.js";
import { npmSelectionImporter } from "../../../tools/importers/npm-versions.js";
import { runImporter } from "../../../tools/importers/run.js";
import { readRecording, replayContext } from "../../../tools/importers/recording.js";
import type { ImporterContext } from "../../../tools/importers/types.js";

test("a capped scan resumes with the original date and selection", async () => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-checkpoint-"));
  try {
    const recording = await readRecording("tests/importers/recordings/npm-deprecated-versions.json");
    const fixture = replayContext(recording);
    const requests: string[] = [];
    const inner: ImporterContext = {
      now: fixture.now,
      fetchText(url, options) {
        requests.push(url);
        return fixture.fetchText(url, options);
      },
    };
    const importer = npmSelectionImporter("versions", ["glob", "rimraf", "uuid"]);
    const scan = (context: ImporterContext) => runImporter(importer, context);
    const first = await scanCheckpoint(inner, directory, "selection-1", 1);
    const { url } = recording.responses[0]!;
    await assert.rejects(scan(first), /request cap/);
    assert.deepEqual(requests, [url]);
    const resumed = await scanCheckpoint({ ...inner, now: new Date("2027-01-01") }, directory, "selection-1", 3);
    assert.equal(resumed.now.toISOString(), fixture.now.toISOString());
    assert.deepEqual(await scan(resumed), await scan(fixture));
    assert.equal(requests.length, 3);
    const other = await scanCheckpoint(inner, directory, "selection-2", 3);
    await scan(other);
    assert.equal(requests.length, 6);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
