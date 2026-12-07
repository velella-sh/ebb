import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";

import { registryV2Issues } from "../src/registry.js";

async function exampleAndValidator() {
  const example = JSON.parse(await readFile(resolve("examples/registry.v2.example.json"), "utf8"));
  const schema = JSON.parse(await readFile(resolve("schemas/registry.v2.schema.json"), "utf8"));
  return { example, validate: new Ajv2020({ allErrors: true }).compile(schema) };
}

test("the v2 registry example matches the registry v2 JSON Schema", async () => {
  const { example, validate } = await exampleAndValidator();
  assert.ok(validate(example), JSON.stringify(validate.errors));
});

test("the registry v2 schema rejects incomplete or ambiguous rules", async (t) => {
  const { example, validate } = await exampleAndValidator();
  type Example = typeof example;
  for (const [name, mutate] of [
    [
      "wrong schema version",
      (value: Example) => {
        value.schemaVersion = "ebb.npm-registry.v1";
      },
    ],
    [
      "missing purl",
      (value: Example) => {
        delete value.rules[0].purl;
      },
    ],
    [
      "versioned purl",
      (value: Example) => {
        value.rules[0].purl = "pkg:npm/request@2.88.2";
      },
    ],
    [
      "purl without type",
      (value: Example) => {
        value.rules[0].purl = "request";
      },
    ],
    [
      "missing vers",
      (value: Example) => {
        delete value.rules[0].vers;
      },
    ],
    [
      "vers without scheme",
      (value: Example) => {
        value.rules[0].vers = "<5.0.0";
      },
    ],
    [
      "unknown event",
      (value: Example) => {
        value.rules[0].event = "sunset";
      },
    ],
    [
      "no sources",
      (value: Example) => {
        value.rules[0].sources = [];
      },
    ],
    [
      "non-https source",
      (value: Example) => {
        value.rules[0].sources[0].url = "http://example.com";
      },
    ],
    [
      "source without an access date",
      (value: Example) => {
        delete value.rules[0].sources[0].accessedAt;
      },
    ],
    [
      "missing provenance",
      (value: Example) => {
        delete value.rules[0].provenance;
      },
    ],
    [
      "missing reviewer",
      (value: Example) => {
        delete value.rules[0].provenance.reviewer;
      },
    ],
    [
      "missing provenance method",
      (value: Example) => {
        delete value.rules[0].provenance.method;
      },
    ],
    [
      "invalid provenance method",
      (value: Example) => {
        value.rules[0].provenance.method = "automatic";
      },
    ],
    [
      "empty provenance reviewers",
      (value: Example) => {
        value.rules[0].provenance.reviewers = [];
      },
    ],
    [
      "timestamp instead of date",
      (value: Example) => {
        value.rules[0].provenance.reviewedAt = "2026-10-13T00:00:00Z";
      },
    ],
    [
      "unknown top-level field",
      (value: Example) => {
        value.rules[0].package = "request";
      },
    ],
    [
      "malformed extension name",
      (value: Example) => {
        value.rules[1]["x-GitHub"] = {};
      },
    ],
    [
      "non-object extension",
      (value: Example) => {
        value.rules[1]["x-github-actions"] = 5;
      },
    ],
    [
      "unknown usage kind",
      (value: Example) => {
        value.rules[0].usage[0].kind = "regex";
      },
    ],
    [
      "zero freshness window",
      (value: Example) => {
        value.freshness.maxReviewAgeDays = 0;
      },
    ],
  ] as const) {
    await t.test(name, () => {
      const invalid = structuredClone(example);
      mutate(invalid);
      assert.equal(validate(invalid), false);
      assert.ok(validate.errors?.length);
    });
  }
});

const symbolMatcher = {
  kind: "symbol",
  language: "javascript",
  module: "react-dom",
  symbol: "render",
  shape: "call",
};

async function symbolValidator() {
  const example = JSON.parse(await readFile(resolve("examples/registry.v2.symbol.example.json"), "utf8"));
  const schema = JSON.parse(await readFile(resolve("schemas/registry.v2.schema.json"), "utf8"));
  return { example, validate: new Ajv2020({ allErrors: true }).compile(schema) };
}

test("the symbol-level example matches the schema and the runtime validator", async () => {
  const { example, validate } = await symbolValidator();
  assert.ok(validate(example), JSON.stringify(validate.errors));
  assert.deepEqual(registryV2Issues(example), []);
});

test("schema and validator agree on symbol matchers", async () => {
  const { example, validate } = await symbolValidator();
  const cases: [string, Record<string, unknown>, boolean][] = [
    ["global without module", { kind: "symbol", language: "typescript", symbol: "Buffer", shape: "construct" }, true],
    ["dotted symbol path", { ...symbolMatcher, symbol: "datetime.utcnow", language: "python" }, true],
    ["option with argument", { ...symbolMatcher, shape: "option", option: "useNewUrlParser", argument: 1 }, true],
    ["option without a name", { ...symbolMatcher, shape: "option" }, false],
    ["option name on a call", { ...symbolMatcher, option: "x" }, false],
    ["argument on a call", { ...symbolMatcher, argument: 0 }, false],
    ["negative argument", { ...symbolMatcher, shape: "option", option: "x", argument: -1 }, false],
    ["construct in Python", { ...symbolMatcher, language: "python", shape: "construct" }, false],
    [
      "method in Python",
      { kind: "symbol", language: "python", module: "unittest", symbol: "assertEquals", shape: "method" },
      true,
    ],
    ["method outside Python", { ...symbolMatcher, shape: "method" }, false],
    ["unknown shape", { ...symbolMatcher, shape: "import" }, false],
    ["unsupported language", { ...symbolMatcher, language: "go" }, false],
    ["missing symbol", { kind: "symbol", language: "javascript", shape: "call" }, false],
    ["symbol with a call expression", { ...symbolMatcher, symbol: "render()" }, false],
    ["symbol with empty segment", { ...symbolMatcher, symbol: "a..b" }, false],
    ["blank replacement", { ...symbolMatcher, replacement: " " }, false],
    ["unknown field", { ...symbolMatcher, regex: "render" }, false],
  ];
  for (const [name, matcher, valid] of cases) {
    const registry = structuredClone(example);
    registry.rules[0].usage = [matcher];
    assert.equal(validate(registry), valid, `schema: ${name}`);
    assert.equal(registryV2Issues(registry).length === 0, valid, `validator: ${name}`);
  }
});

test("schema validates confidence and confidenceNote", async () => {
  const { example, validate } = await exampleAndValidator();

  for (const level of ["confirmed", "likely", "tentative"]) {
    const reg = structuredClone(example);
    reg.rules[0].confidence = level;
    reg.rules[0].confidenceNote = "Reason for confidence assessment";
    assert.equal(validate(reg), true, `valid confidence level: ${level}`);
  }

  // Optionality
  const regOptional = structuredClone(example);
  delete regOptional.rules[0].confidence;
  delete regOptional.rules[0].confidenceNote;
  assert.equal(validate(regOptional), true, "confidence is optional");

  // Invalid confidence value
  const regInvalid = structuredClone(example);
  regInvalid.rules[0].confidence = "unknown-level";
  assert.equal(validate(regInvalid), false, "rejects unknown confidence value");

  // Empty confidenceNote
  const regEmptyNote = structuredClone(example);
  regEmptyNote.rules[0].confidenceNote = "";
  assert.equal(validate(regEmptyNote), false, "rejects empty confidenceNote");
});

test("schema validates structured replacements", async () => {
  const { example, validate } = await exampleAndValidator();

  // Valid replacements with successor, alternative, upgrade
  const validItems = [
    {
      purl: "pkg:npm/sass",
      name: "sass",
      kind: "successor",
    },
    {
      purl: "pkg:npm/%40babel/preset-env",
      vers: "vers:npm/>=7.0.0",
      name: "@babel/preset-env",
      kind: "upgrade",
      note: "Standard Babel compiler preset",
    },
    {
      purl: "pkg:npm/terser",
      name: "terser",
      kind: "alternative",
    },
  ];

  const regValid = structuredClone(example);
  regValid.rules[0].replacements = validItems;
  assert.equal(validate(regValid), true, "accepts valid replacements list");

  // Optionality
  const regWithout = structuredClone(example);
  delete regWithout.rules[0].replacements;
  assert.equal(validate(regWithout), true, "replacements is optional");

  // Invalid: missing purl
  const regMissingPurl = structuredClone(example);
  regMissingPurl.rules[0].replacements = [{ name: "sass", kind: "successor" }];
  assert.equal(validate(regMissingPurl), false, "rejects item without purl");

  // Invalid: versioned purl in replacement
  const regVersionedPurl = structuredClone(example);
  regVersionedPurl.rules[0].replacements = [{ purl: "pkg:npm/sass@1.0.0", name: "sass", kind: "successor" }];
  assert.equal(validate(regVersionedPurl), false, "rejects replacement purl with version");

  // Invalid: missing name
  const regMissingName = structuredClone(example);
  regMissingName.rules[0].replacements = [{ purl: "pkg:npm/sass", kind: "successor" }];
  assert.equal(validate(regMissingName), false, "rejects item without name");

  // Invalid: empty name
  const regEmptyName = structuredClone(example);
  regEmptyName.rules[0].replacements = [{ purl: "pkg:npm/sass", name: "", kind: "successor" }];
  assert.equal(validate(regEmptyName), false, "rejects item with empty name");

  // Invalid: missing kind
  const regMissingKind = structuredClone(example);
  regMissingKind.rules[0].replacements = [{ purl: "pkg:npm/sass", name: "sass" }];
  assert.equal(validate(regMissingKind), false, "rejects item without kind");

  // Invalid: unknown kind
  const regUnknownKind = structuredClone(example);
  regUnknownKind.rules[0].replacements = [{ purl: "pkg:npm/sass", name: "sass", kind: "invalid-kind" }];
  assert.equal(validate(regUnknownKind), false, "rejects unknown kind");

  // Invalid: vers without scheme
  const regBadVers = structuredClone(example);
  regBadVers.rules[0].replacements = [{ purl: "pkg:npm/sass", name: "sass", kind: "successor", vers: "^1.0.0" }];
  assert.equal(validate(regBadVers), false, "rejects vers without scheme");

  // Invalid: unknown additional property
  const regExtra = structuredClone(example);
  regExtra.rules[0].replacements = [{ purl: "pkg:npm/sass", name: "sass", kind: "successor", extra: 123 }];
  assert.equal(validate(regExtra), false, "rejects additional properties");

  // Invalid: empty note
  const regEmptyNote = structuredClone(example);
  regEmptyNote.rules[0].replacements = [{ purl: "pkg:npm/sass", name: "sass", kind: "successor", note: "" }];
  assert.equal(validate(regEmptyNote), false, "rejects empty note");
});

test("the optional review trail and cited evidence absences validate", async () => {
  const { example, validate } = await exampleAndValidator();
  const rule = example.rules[0];
  const source = rule.sources[0].url;
  delete rule.deadline;
  delete rule.replacements;
  rule.singleSource = { reason: "sole-publisher", note: "The official publisher records the change." };
  rule.noDeadline = { reason: "vendor-gives-no-date", source, checkedAt: "2026-12-05" };
  rule.noSuccessor = { reason: "vendor-names-none", source };
  rule.provenance.checks = [{ check: "schema", result: "pass", at: "2026-12-05", tool: "ebb-review-trail@0.2.2" }];
  const changed = structuredClone(example);
  assert.ok(validate(example), JSON.stringify(validate.errors));
  assert.deepEqual(registryV2Issues(example), []);
  changed.rules[0].deadline = "2027-01-01";
  changed.rules[0].replacements = [];
  changed.rules[0].noDeadline.source = "https://example.test/other";
  changed.rules[0].noSuccessor.source = "https://example.test/other";
  assert.match(registryV2Issues(changed).join("\n"), /noDeadline cannot appear with deadline/);
  assert.match(registryV2Issues(changed).join("\n"), /noSuccessor cannot appear with replacements/);
  assert.match(registryV2Issues(changed).join("\n"), /noDeadline must contain.*cited source/);
  assert.match(registryV2Issues(changed).join("\n"), /noSuccessor must contain.*cited source/);
  for (const version of ["v2.1--rc.1+build-2+metadata", "a123456", "1--", "1+--"]) {
    rule.provenance.checks[0].tool = "ebb-review-trail@" + version;
    assert.ok(validate(example), version);
    assert.deepEqual(registryV2Issues(example), [], version);
  }
  for (const version of ["1++build", "1-build+", "1+" + "-".repeat(10_000) + "!"]) {
    rule.provenance.checks[0].tool = "ebb-review-trail@" + version;
    assert.equal(validate(example), false);
    assert.match(registryV2Issues(example).join("\n"), /provenance.checks.*versioned tool/);
  }
  rule.provenance.checks[0].tool = "unversioned";
  assert.equal(validate(example), false);
  assert.match(registryV2Issues(example).join("\n"), /provenance.checks.*versioned tool/);
  rule.provenance.checks[0].tool = "ebb-review-trail@a123456";
  rule.provenance.checks[0].at = "2026-02-29";
  assert.match(registryV2Issues(example).join("\n"), /provenance.checks.*valid result, day/);
});
