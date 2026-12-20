import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

test("the CLI exercises each edge vector file against the JavaScript adapter", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "ebb-conformance-edges-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  for (const name of ["extension-fields", "vers-edges", "dates", "aliases", "replacements", "unmaintained"]) {
    await t.test(name, async () => {
      const vectors = `conformance/vectors/${name}.json`;
      const report = join(temp, `${name}.json`);
      const run = spawnSync(
        process.execPath,
        [
          "dist/src/cli.js",
          "conformance",
          "consumer",
          "--vectors",
          vectors,
          "--report",
          report,
          "--",
          process.execPath,
          "--experimental-strip-types",
          "conformance/adapters/ebb-js.ts",
        ],
        { encoding: "utf8", timeout: 15_000 },
      );
      assert.ifError(run.error);
      const { results } = JSON.parse(await readFile(report, "utf8"));
      const inputs = JSON.parse(await readFile(vectors, "utf8")) as { id: string }[];
      assert.deepEqual(
        results,
        inputs.map(({ id }) => ({ id, status: "pass" })),
      );
      assert.equal(run.status, 0, run.stderr);
    });
  }
});
