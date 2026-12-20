import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { type ChangeClass, compareCatalogs, type Schema } from "../../tools/schema-evolution/diff.js";

interface Fixture {
  name: string;
  class: ChangeClass;
  pointer: string;
  before: Schema;
  after: Schema;
  instance: unknown;
  afterAccepts: boolean;
}

const file = "schemas/example.schema.json";
const catalog = (value: Schema) => new Map([[file, value]]);
const fixtures = JSON.parse(readFileSync("tests/schema-evolution/fixtures/changes.json", "utf8")) as Fixture[];

for (const fixture of fixtures) {
  test(fixture.name, () => {
    const validator = new Ajv2020();
    assert.ok(validator.compile(fixture.before)(fixture.instance));
    assert.equal(validator.compile(fixture.after)(fixture.instance), fixture.afterAccepts);
    const changes = compareCatalogs(catalog(fixture.before), catalog(fixture.after));
    assert.deepEqual(
      changes.map((change) => [change.class, change.pointer]),
      [[fixture.class, fixture.pointer]],
    );
  });
}

test("uses JSON pointer escapes and follows a retargeted local reference", () => {
  const defs = { "old/~": { type: "number" }, "new/~": { type: "integer" } };
  const a = { $defs: defs, $ref: "#/$defs/old~1~0" };
  const b = { $defs: defs, $ref: "#/$defs/new~1~0" };
  const changes = compareCatalogs(catalog(a), catalog(b));
  assert.deepEqual(
    changes.map((change) => [change.class, change.pointer]),
    [["breaking", "/$ref/type"]],
  );

  const changedDefinitions = compareCatalogs(
    catalog(a),
    catalog({ ...a, $defs: { ...defs, "old/~": { type: "integer" } } }),
  );
  assert.deepEqual(
    changedDefinitions.map((change) => change.pointer),
    ["/$defs/old~1~0/type"],
  );
});

test("checks sibling schemas locally and keeps changed external references unknown", () => {
  const dependency = "schemas/types.schema.json";
  const before = new Map<string, Schema>([
    [file, { $ref: "types.schema.json" }],
    [dependency, { $id: "https://example.invalid/schemas/types.schema.json", type: "number" }],
  ]);
  assert.equal(
    compareCatalogs(before, new Map(before).set(file, { $ref: "https://example.invalid/schemas/types.schema.json" }))[0]
      ?.class,
    "editorial",
  );
  assert.equal(
    compareCatalogs(before, new Map(before).set(file, { $ref: "https://remote.invalid/schema" }))[0]?.class,
    "unknown",
  );
  assert.equal(
    compareCatalogs(
      before,
      new Map(before).set(dependency, { $id: "https://example.invalid/renamed", type: "number" }),
    )[0]?.class,
    "breaking",
  );
});

test("conservatively handles open properties, pattern replacement and unordered validation arrays", () => {
  assert.equal(
    compareCatalogs(
      catalog({ type: "object" }),
      catalog({ type: "object", properties: { note: { type: "string" } } }),
    )[0]?.class,
    "unknown",
  );
  assert.equal(compareCatalogs(catalog({ pattern: "^pkg:" }), catalog({ pattern: "^pkg:npm/" }))[0]?.class, "unknown");
  assert.deepEqual(
    compareCatalogs(catalog({ enum: [1, 2], required: ["a", "b"] }), catalog({ enum: [2, 1], required: ["b", "a"] })),
    [],
  );
});

test("preserves an earlier property constraint as a union under an unchanged guard", () => {
  const major = { properties: { version: { type: "string", pattern: "^[1-9][0-9]*$" } } };
  const decimal = { properties: { version: { const: "3.1" } } };
  const guard = { properties: { family: { const: "ubuntu" } } };
  const before = catalog({ type: "object", if: guard, else: major });
  const widened = catalog({ type: "object", if: guard, else: { anyOf: [major, decimal] } });
  assert.deepEqual(
    compareCatalogs(before, widened).map(({ class: changeClass, pointer }) => [changeClass, pointer]),
    [["additive", "/else"]],
  );
  assert.ok(
    compareCatalogs(
      before,
      catalog({ type: "object", if: guard, else: { anyOf: [major, decimal], required: ["version"] } }),
    ).some(({ class: changeClass }) => changeClass === "breaking"),
  );
  assert.ok(
    compareCatalogs(before, catalog({ type: "object", if: decimal, else: { anyOf: [major, decimal] } })).some(
      ({ class: changeClass }) => changeClass === "unknown",
    ),
  );
});

test("an unchanged local constraint remains additive inside anyOf", () => {
  const published = { type: "string", pattern: "^pkg:docker/library/[a-z]+$" };
  const alternative = { type: "string", pattern: "^pkg:docker/opensuse/[a-z]+$" };
  const candidate = { anyOf: [published, alternative], description: "Published image identities" };
  const validate = new Ajv2020().compile(candidate);
  assert.ok(validate("pkg:docker/library/node"));
  assert.ok(validate("pkg:docker/opensuse/leap"));
  assert.equal(compareCatalogs(catalog(published), catalog(candidate))[0]?.class, "additive");

  const ref = { $ref: "#/$defs/purl" };
  assert.ok(
    compareCatalogs(catalog(ref), catalog({ anyOf: [ref, alternative] })).some(({ class: kind }) => kind === "unknown"),
  );
});

test("a new file cannot silently reuse a published canonical schema ID", () => {
  const published = { $id: "https://example.invalid/schema", type: "object" };
  const old = catalog(published);
  const after = new Map(old).set("schemas/second.schema.json", { ...published, type: "array" });
  const changes = compareCatalogs(old, after);
  assert.ok(changes.some(({ class: kind, pointer }) => kind === "unknown" && pointer === "/$id"));
});

test("classifies changes inside oneOf branches with stable, disjoint kinds", () => {
  const branch = (kind: string, language: string[]) => ({
    type: "object",
    required: ["kind", "language"],
    properties: { kind: { const: kind }, language: { enum: language } },
  });
  const imports = branch("import", ["java", "kotlin"]);
  const initial = { oneOf: [imports, branch("call", ["javascript"])] };
  const widened = { oneOf: [imports, branch("call", ["javascript", "java", "kotlin"])] };
  const ajv = new Ajv2020();
  const existing = ajv.compile(initial);
  const updated = ajv.compile(widened);
  for (const instance of [
    { kind: "call", language: "javascript" },
    { kind: "import", language: "java" },
  ]) {
    assert.ok(existing(instance));
    assert.ok(updated(instance));
  }
  assert.ok(!existing({ kind: "call", language: "java" }));
  assert.ok(updated({ kind: "call", language: "java" }));
  assert.deepEqual(
    compareCatalogs(catalog(initial), catalog(widened)).map(({ class: kind, pointer }) => [kind, pointer]),
    [["additive", "/oneOf/1/properties/language/enum"]],
  );
  assert.deepEqual(
    compareCatalogs(catalog(widened), catalog(initial)).map(({ class: kind, pointer }) => [kind, pointer]),
    [["breaking", "/oneOf/1/properties/language/enum"]],
  );

  const overlap = { oneOf: [imports, branch("import", ["javascript", "java"])] };
  assert.ok(!ajv.compile(overlap)({ kind: "import", language: "java" }));
  assert.equal(compareCatalogs(catalog(initial), catalog(overlap))[0]?.class, "unknown");
});

test("classifies new optional fields in a closed conditional schema without relaxing overlap checks", () => {
  const prior: Schema = {
    type: "object",
    required: ["event"],
    properties: { event: { enum: ["scheduled", "deprecated"] }, date: { type: "string" } },
    patternProperties: { "^x-": { type: "object" } },
    additionalProperties: false,
    allOf: [{ if: { properties: { event: { const: "scheduled" } } }, then: { required: ["date"] } }],
  };
  if (typeof prior !== "object") throw new Error("Expected an object schema.");
  const properties = prior.properties as Record<string, Schema>;
  const optional = { ...prior, properties: { ...properties, note: { type: "string" } } };
  const overlapping = { ...prior, properties: { ...properties, "x-note": { type: "string" } } };
  const ajv = new Ajv2020({ strict: false });
  const old = ajv.compile(prior);
  const updated = ajv.compile(optional);
  assert.ok(old({ event: "deprecated" }));
  assert.ok(updated({ event: "deprecated" }));
  assert.ok(updated({ event: "scheduled", date: "2027-01-03", note: "Vendor policy" }));
  assert.equal(old({ event: "scheduled", date: "2027-01-03", note: "Vendor policy" }), false);
  assert.equal(updated({ event: "scheduled" }), false);
  assert.equal(compareCatalogs(catalog(prior), catalog(optional))[0]?.class, "additive");
  assert.equal(compareCatalogs(catalog(prior), catalog(overlapping))[0]?.class, "unknown");
});
