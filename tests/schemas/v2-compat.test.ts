import assert from "node:assert/strict";
import { test } from "node:test";
import type { AnySchemaObject } from "ajv";
import { Ajv2020 } from "ajv/dist/2020.js";
import { lifecycleValidators, readJson, registryPaths } from "./fixtures.js";
import { lifecycleSchemaUrl } from "../../tools/static-api/schemas.js";

function propertyDescriptions(schema: AnySchemaObject): string[] {
  const labels: string[] = [];
  for (const [key, value] of Object.entries(schema)) {
    if (["if", "then", "else", "not"].includes(key)) continue;
    if (key === "properties") {
      for (const [field, property] of Object.entries(value as Record<string, AnySchemaObject>)) {
        const description = String(property.description ?? "");
        if (!/^ELF-[A-Z]+-\d{2}\b/u.test(description)) labels.push(field);
      }
    }
    if (Array.isArray(value)) {
      for (const item of value) if (item && typeof item === "object") labels.push(...propertyDescriptions(item));
    } else if (value && typeof value === "object") labels.push(...propertyDescriptions(value));
  }
  return labels;
}

test("the v2 and lifecycle document schemas agree on the registry corpus and their documented exceptions", async () => {
  const schemas = await lifecycleValidators();
  const validate = schemas.get("document");
  const legacy = new Ajv2020({ allErrors: true }).compile(await readJson("schemas/registry.v2.schema.json"));
  const examplePath = "examples/registry.v2.example.json";
  for (const path of [...(await registryPaths()), examplePath, "examples/registry.v2.symbol.example.json"]) {
    const data = await readJson(path);
    assert.ok(legacy(data), `${path}: ${JSON.stringify(legacy.errors)}`);
    assert.ok(validate(data), `${path}: ${JSON.stringify(validate.errors)}`);
  }

  const example = (await readJson(examplePath)) as { rules: Array<Record<string, unknown>> };
  type Rule = (typeof example.rules)[number];
  const mutations: Array<[string, (rule: Rule) => void, boolean, boolean]> = [
    [
      "missing required rule id",
      (rule) => {
        delete rule.id;
      },
      false,
      false,
    ],
    [
      "unrecognized field",
      (rule) => {
        rule.other = true;
      },
      false,
      false,
    ],
    [
      "invalid calendar sequence",
      (rule) => {
        rule["x-ical"] = { sequence: -1 };
      },
      false,
      false,
    ],
    [
      "active boundary without deadline",
      (rule) => {
        rule.event = "end-of-active-support";
        delete rule.deadline;
      },
      true,
      false,
    ],
    [
      "scheduled boundary without deadline",
      (rule) => {
        rule.event = "scheduled-end-of-life";
        rule.severity = "low";
        delete rule.deadline;
      },
      true,
      false,
    ],
    [
      "scheduled end of life with high severity",
      (rule) => {
        rule.event = "scheduled-end-of-life";
        rule.severity = "high";
        rule.deadline = "2026-01-01";
      },
      true,
      false,
    ],
    [
      "tentative confidence without note",
      (rule) => {
        rule.confidence = "tentative";
        delete rule.confidenceNote;
      },
      true,
      false,
    ],
    [
      "invalid JSON Pointer escape",
      (rule) => {
        (rule.sources as Rule[])[0]!.pointer = "/eol/~x";
      },
      true,
      false,
    ],
  ];
  for (const [label, mutate, v2, version1] of mutations) {
    const data = structuredClone(example);
    mutate(data.rules[0]!);
    assert.equal(legacy(data), v2, `v2: ${label}`);
    assert.equal(validate(data), version1, `1.0: ${label}`);
  }

  const withSchema = { ...example, $schema: lifecycleSchemaUrl + "document.schema.json" };
  assert.equal(legacy(withSchema), false);
  assert.equal(validate(withSchema), true);
  assert.equal(validate({ ...withSchema, $schema: "https://example.test/other.json" }), false);
  for (const file of schemas.files) {
    assert.deepEqual(propertyDescriptions(await readJson("schemas/lifecycle/" + file)), [], file);
  }
});

test("component and prediction schemas reject records missing profile evidence or range", async () => {
  const schemas = await lifecycleValidators();
  for (const [file, schema, field] of [
    ["runtime-support.compat", "runtime-support", "requires"],
    ["image-variants", "image-variants", "source"],
    ["codenames", "codenames", "source"],
    ["predictions", "prediction", "predictedEnd"],
  ] as const) {
    const table = await readJson("registry/tables/" + file + ".json");
    const rows = table.rows ?? table.predictions;
    const first = structuredClone(rows[0]) as Record<string, unknown>;
    delete first[field];
    const validate = schemas.get(schema);
    assert.equal(validate({ ...table, [table.rows === undefined ? "predictions" : "rows"]: [first] }), false, file);
  }
});
