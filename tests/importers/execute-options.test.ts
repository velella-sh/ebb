import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { execute } from "../../tools/importers/run.js";

test("a run can record, fingerprint, checkpoint and replay what it read", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "ebb-execute-"));
  const live = globalThis.fetch;
  globalThis.fetch = async () => new Response("body");
  t.after(async () => {
    globalThis.fetch = live;
    await rm(directory, { recursive: true, force: true });
  });
  const importer = (id: string) =>
    ({
      id,
      format: "compatibility",
      import: async (context: { fetchText(url: string, options?: object): Promise<string> }) => ({
        rules: [],
        read: [
          await context.fetchText("https://example.test/a"),
          await context.fetchText("https://example.test/b", { refresh: true }),
        ],
      }),
    }) as unknown as Parameters<typeof execute>[0];
  const path = (name: string) => join(directory, name);

  await execute(importer("demo"), { record: path("recording.json"), sourceHash: path("hash"), now: "2026-12-20" });
  assert.match(await readFile(path("hash"), "utf8"), /^[a-f0-9]{64}\n$/u);
  const replayed = await execute(importer("demo"), { replay: path("recording.json") });
  assert.deepEqual((replayed as unknown as { read: string[] }).read, ["body", "body"]);
  await assert.rejects(execute(importer("other"), { replay: path("recording.json") }), /Recording is for/u);

  await execute(importer("pypi-status"), { evidenceOut: path("evidence.json"), requestCap: 5 });
  await execute(importer("demo"), {
    evidenceOut: path("deferred.json"),
    deferredEvidence: true,
    checkpoint: { directory: path("checkpoint"), key: "2026-12-20", cap: 10 },
  });
  assert.equal(JSON.parse(await readFile(path("deferred.json"), "utf8")).importer, "demo");

  await assert.rejects(execute(importer("demo"), { record: "a", replay: "b" }), /not both/u);
  await assert.rejects(execute(importer("demo"), { now: "today" }), /--now must be/u);
});
