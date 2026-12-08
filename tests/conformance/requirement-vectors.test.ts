import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { runConformance } from "../../src/conformance/cli.js";
import { readJson } from "../schemas/fixtures.js";

for (const name of ["requirements", "evidence"]) {
  test(`the consumer verifies every ${name} vector`, async (context) => {
    const file = `conformance/vectors/${name}.json`;
    const ajv = new Ajv2020({ allErrors: true });
    for (const name of ["rule", "runtime-support"])
      ajv.addSchema(await readJson(`schemas/lifecycle/${name}.schema.json`));
    const validate = ajv.compile(await readJson("conformance/requirement-vector.schema.json"));
    const vectors = JSON.parse(await readFile(file, "utf8")) as { id: string }[];
    assert.ok(validate(vectors), JSON.stringify(validate.errors));
    assert.equal(new Set(vectors.map(({ id }) => id)).size, vectors.length);

    const root = await mkdtemp(join(tmpdir(), "ebb-requirement-vectors-"));
    context.after(() => rm(root, { force: true, recursive: true }));
    const report = join(root, "conformance.json");
    let diagnostics = "";
    const args = [
      "consumer",
      "--profiles",
      "spec-requirements",
      "--vectors",
      file,
      "--report",
      report,
      "--",
      process.execPath,
      "--experimental-strip-types",
      "conformance/adapters/requirements-js.ts",
    ];
    const io = { write: (text: string) => (diagnostics += text) };
    const exit = await runConformance(args, { stdout: io, stderr: io });
    const results = JSON.parse(await readFile(report, "utf8"));
    assert.equal(exit, 0, JSON.stringify(results) + diagnostics);
    assert.deepEqual(
      results.results,
      vectors.map(({ id }) => ({ id, status: "pass" })),
    );
  });
}
