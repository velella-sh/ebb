import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { runConformance } from "../../src/conformance/cli.js";
import { readJson } from "../schemas/fixtures.js";

interface ProducerVector {
  id: string;
  spec: string[];
  document: unknown;
  expected: { status: "valid" } | { status: "invalid"; error: string };
}

test("producer vectors pass through the conformance producer command", async (context) => {
  const ajv = new Ajv2020({ allErrors: true });
  const valid = ajv.compile<ProducerVector[]>(await readJson("conformance/producer-vector.schema.json"));
  const vectors = JSON.parse(await readFile("conformance/vectors/producer.json", "utf8")) as ProducerVector[];
  assert.ok(valid(vectors), JSON.stringify(valid.errors));
  assert.equal(new Set(vectors.map(({ id }) => id)).size, vectors.length);

  const root = await mkdtemp(join(tmpdir(), "ebb-producer-vectors-"));
  context.after(() => rm(root, { force: true, recursive: true }));
  for (const { id, spec, document, expected } of vectors) {
    await context.test(id, async () => {
      const file = join(root, id + ".json");
      await writeFile(file, JSON.stringify(document));
      let diagnostics = "";
      const exit = await runConformance(["producer", file], {
        stdout: { write: () => undefined },
        stderr: { write: (text) => (diagnostics += text) },
      });
      if (expected.status === "valid") {
        assert.equal(exit, 0, diagnostics);
      } else {
        assert.equal(exit, 1, diagnostics);
        assert.ok(spec.includes(expected.error));
        assert.ok(
          diagnostics.split("\n").some((line) => line.startsWith(expected.error + " ")),
          diagnostics,
        );
      }
    });
  }
});
