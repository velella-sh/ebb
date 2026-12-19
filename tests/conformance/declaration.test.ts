import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import {
  declarationAnswer,
  declarationSchemaId,
  type DeclarationRequest,
} from "../../tools/rules/lifecycle-declaration.js";
import { lifecycleValidators, readJson } from "../schemas/fixtures.js";

const specification = "docs/spec/declaration.md";
const vectorPath = "conformance/vectors/declaration.json";

interface DeclarationVector {
  id: string;
  spec: string[];
  declaration: DeclarationRequest;
  expected: unknown;
}

async function vectors() {
  return JSON.parse(await readFile(vectorPath, "utf8")) as DeclarationVector[];
}

test("declaration vectors are portable and cover each normative requirement with valid and invalid examples", async () => {
  const ajv = new Ajv2020();
  for (const name of ["rule", "prediction"]) {
    ajv.addSchema(await readJson(`schemas/lifecycle/${name}.schema.json`));
  }
  const checkVectors = ajv.compile(await readJson("conformance/vector.schema.json"));
  const validate = (await lifecycleValidators()).get("declaration");
  const cases = await vectors();
  assert.ok(checkVectors(cases), JSON.stringify(checkVectors.errors));
  assert.equal(new Set(cases.map(({ id }) => id)).size, cases.length);
  const spec = await readFile(specification, "utf8");
  for (const [, id] of spec.matchAll(/^### (ELF-DECLARATION-[0-9]+)$/gm)) {
    assert.ok(
      cases.some((entry) => entry.spec.includes(id!) && (entry.expected as { status: string }).status === "valid"),
      id,
    );
    assert.ok(
      cases.some((entry) => (entry.expected as { error?: string }).error === id),
      id,
    );
  }
  for (const { id, declaration, expected } of cases)
    assert.deepEqual(declarationAnswer(declaration, validate), expected, id);
});

test("the documented standalone and npm examples use the public schema and embedded definition", async () => {
  const ajv = new Ajv2020();
  const declarationSchema = await readJson("schemas/lifecycle/declaration.schema.json");
  ajv.addSchema(declarationSchema);
  const embedded = ajv.getSchema(declarationSchemaId + "#/$defs/embedded");
  assert.ok(embedded);
  for (const path of [specification, "docs/lifecycle-file.md"]) {
    const documentation = await readFile(path, "utf8");
    for (const [, block] of documentation.matchAll(/```json\n([\s\S]*?)\n```/gu)) {
      const document = JSON.parse(block!);
      const format = "$schema" in document ? "standalone" : "npm";
      if (typeof document.lifecycle === "string") continue;
      assert.deepEqual(declarationAnswer({ format, document }, ajv.getSchema(declarationSchemaId)!), {
        status: "valid",
        ...("cle" in document && { cle: document.cle, rules: [] }),
      });
      if (format === "npm") assert.ok(embedded(document.lifecycle), JSON.stringify(embedded.errors));
    }
  }
  assert.equal(embedded({ component: "pkg:npm/example", cle: "https://example.org/cle.json" }), false);
});

test("source examples and their expected outputs agree with the independent conversion vectors", async (t) => {
  const validate = (await lifecycleValidators()).get("declaration");
  const cases = await vectors();
  for (const [format, filename] of [
    ["standalone", "lifecycle.json"],
    ["npm", "package.json"],
    ["pypi", "pyproject.toml"],
  ] as const) {
    await t.test(format, async (fixture) => {
      const directory = `examples/declaration/${format}`;
      const { evidence, ...expected } = JSON.parse(await readFile(`${directory}/expected.json`, "utf8"));
      const path = `${directory}/${filename}`;
      let document: unknown;
      if (format === "pypi") {
        const result = spawnSync(
          "python3",
          ["-c", "import json,sys,tomllib; print(json.dumps(tomllib.load(open(sys.argv[1], 'rb'))))", path],
          { encoding: "utf8" },
        );
        if (
          (result.error as NodeJS.ErrnoException | undefined)?.code === "ENOENT" ||
          result.stderr?.includes("No module named 'tomllib'")
        ) {
          fixture.skip("Python 3.11+ is needed to parse the TOML fixture");
          return;
        }
        assert.equal(result.status, 0, result.stderr);
        document = JSON.parse(result.stdout);
      } else {
        document = JSON.parse(await readFile(path, "utf8"));
      }
      const vector = cases.find(({ id }) => id === `declaration-${format}-conversion`);
      assert.deepEqual(vector?.declaration, { format, document, evidence });
      assert.deepEqual(vector?.expected, expected);
      assert.deepEqual(declarationAnswer({ format, document, evidence }, validate), expected);
    });
  }
});

test("Ebb's packaged manifest points to its valid root declaration", async () => {
  const validate = (await lifecycleValidators()).get("declaration");
  const root = await readJson("lifecycle.json");
  const manifest = await readJson("package.json");
  assert.equal(manifest.lifecycle, "./lifecycle.json");
  assert.ok(manifest.files.includes("lifecycle.json"));
  assert.ok(validate(root), JSON.stringify(validate.errors));
  assert.deepEqual(
    declarationAnswer({ format: "npm", document: manifest, root, files: { "lifecycle.json": root } }, validate),
    {
      status: "valid",
    },
  );
});
