import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { declarationStructure } from "../../src/validate/declaration.js";
import { standaloneValidators, type SchemaValidator } from "../../src/validate/issues.js";
import { tomlSource } from "../../src/validate/toml.js";
import { declarationAnswer, type DeclarationRequest } from "../../tools/rules/lifecycle-declaration.js";
import { lifecycleValidators, readJson } from "../schemas/fixtures.js";

test("the packed standalone schema implementation agrees with Ajv on each declaration vector and example", async () => {
  const ajv = (await lifecycleValidators()).get("declaration");
  const { validateDeclaration } = await standaloneValidators();
  const vectors = (await readJson("conformance/vectors/declaration.json")) as {
    id: string;
    declaration: DeclarationRequest;
    expected: unknown;
  }[];

  function agree(input: unknown, label: string, generated: SchemaValidator = validateDeclaration) {
    assert.equal(declarationStructure(input, generated).length === 0, ajv(input), label);
  }
  for (const { id, declaration, expected } of vectors) {
    const result = declarationAnswer(declaration, validateDeclaration);
    assert.deepEqual(result, declarationAnswer(declaration, ajv), id);
    assert.deepEqual(result, expected, id);
    if (declaration.format === "standalone") agree(declaration.document, id);
    if ("root" in declaration) agree(declaration.root, id);
    for (const value of Object.values(declaration.files ?? {})) agree(value, id);
  }

  for (const [format, file] of [
    ["standalone", "lifecycle.json"],
    ["npm", "package.json"],
    ["pypi", "pyproject.toml"],
  ] as const) {
    const path = `examples/declaration/${format}/${file}`;
    const document = format === "pypi" ? tomlSource(path, await readFile(path, "utf8")).input : await readJson(path);
    if (format === "standalone") agree(document, path);
    const request = { format, document };
    assert.deepEqual(declarationAnswer(request, validateDeclaration), declarationAnswer(request, ajv), path);
    assert.equal((declarationAnswer(request, validateDeclaration) as { status: string }).status, "valid", path);
  }

  for (const file of ["docs/lifecycle-file.md", "docs/spec/declaration.md"]) {
    const content = await readFile(file, "utf8");
    for (const [, language, raw] of content.matchAll(/```(json|toml)\n([\s\S]*?)\n```/gu)) {
      if (language === "toml") {
        const document = tomlSource(file, raw!).input;
        assert.deepEqual(
          declarationAnswer({ format: "pypi", document }, validateDeclaration),
          declarationAnswer({ format: "pypi", document }, ajv),
        );
      } else {
        const document = JSON.parse(raw!);
        if ("$schema" in document) agree(document, file);
        const request: DeclarationRequest = {
          format: "$schema" in document ? "standalone" : "npm",
          document,
        };
        assert.deepEqual(declarationAnswer(request, validateDeclaration), declarationAnswer(request, ajv), file);
      }
    }
  }

  assert.throws(() => agree(null, "planted acceptance mismatch", () => true), /planted acceptance mismatch/u);
});
