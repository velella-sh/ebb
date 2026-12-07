import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { runConsumer, type Vector } from "../../src/conformance/consumer.js";
import { readJson } from "../schemas/fixtures.js";

test("the optional SBOM vectors conform to the suite schema and cover the enrichment profile", async () => {
  const ajv = new Ajv2020({ strictRequired: false });
  for (const name of ["rule", "prediction"]) ajv.addSchema(await readJson(`schemas/lifecycle/${name}.schema.json`));
  const validate = ajv.compile(await readJson("conformance/vector.schema.json"));
  const vectors = (await readJson("conformance/vectors/sbom.json")) as (Vector & { spec: string[] })[];
  assert.ok(validate(vectors), JSON.stringify(validate.errors));
  const spec = await readFile("docs/spec/mapping.md", "utf8");
  for (const [, requirement] of spec.matchAll(/^### (ELF-SBOM-\d+)$/gm)) {
    assert.ok(
      vectors.some((vector) => vector.spec.includes(requirement!)),
      requirement,
    );
  }
  assert.deepEqual(
    await runConsumer([process.execPath, "--experimental-strip-types", "conformance/adapters/sbom-js.ts"], vectors, {
      profiles: ["sbom-lifecycle"],
    }),
    vectors.map(({ id }) => ({ id, status: "pass" })),
  );
});
