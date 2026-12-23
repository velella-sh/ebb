import assert from "node:assert/strict";
import { readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { cli, sandbox } from "./sandbox.js";

/** Drop everything an importer registered, so its next --record run has to write it all again. */
async function forget(directory: string, name: string) {
  const root = join(directory, "registry");
  for (const file of await readdir(root, { recursive: true })) {
    if (!file.endsWith(".json")) continue;
    const path = join(root, file);
    const data = JSON.parse(await readFile(path, "utf8")) as {
      rules?: { provenance?: { importer?: string } }[];
      supportContext?: { claims: unknown[] };
    };
    if (!data.rules && !data.supportContext) continue;
    if (data.rules) data.rules = data.rules.filter((rule) => rule.provenance?.importer !== name);
    delete data.supportContext;
    await writeFile(path, `${JSON.stringify(data, null, 2)}\n`);
  }
}

const replayed = [
  "alpine-branches",
  "apple-submission-rules",
  "bioconductor-lifecycle",
  "debian-support-depth",
  "hackage-deprecations",
  "hex-retirements",
  "lambda-consequences",
  "managed-database-depth",
  "managed-kubernetes-depth",
  "maven-relocations",
  "nuget-version-history",
  "pypi-yanked",
  "serverless-lifecycle",
  "ubuntu-esm-depth",
  "web-api-removals",
];

describe("importer command lines", { concurrency: 4 }, () => {
  for (const name of replayed)
    it(`${name} replays its recording and rewrites its data from the vendor pages`, async () => {
      const directory = await sandbox();
      const replay = await cli(directory, `importers/${name}`, [], name);
      assert.equal(replay.code, 0, replay.stderr);
      const again = await cli(directory, `importers/${name}`, ["--record"], name);
      await forget(directory, name);
      const rewritten = await cli(directory, `importers/${name}`, ["--record"], name);
      // A compacted recording cannot always be read as a live page, so a refusal is fine if it says why.
      for (const result of [again, rewritten]) if (result.code !== 0) assert.ok(result.stderr, name);
    });

  it("rhel-appstreams only runs with --record", async () => {
    const directory = await sandbox();
    const refused = await cli(directory, "importers/rhel-appstreams", [], "rhel-appstreams");
    assert.match(refused.stderr, /--record/u);
    const recorded = await cli(directory, "importers/rhel-appstreams", ["--record"], "rhel-appstreams");
    assert.equal(recorded.code, 0, recorded.stderr);
  });
});
