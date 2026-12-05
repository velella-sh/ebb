import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { checkProducer } from "../../src/conformance/producer.js";
import type { RegistryV2 } from "../../src/registry.js";
import { lifecycleValidators, readJson, registryPaths } from "../schemas/fixtures.js";

const vectorFiles = ["matching", "events", "predictions", "aliases", "vers-edges", "dates", "replacements"];
const fixtures = await Promise.all(
  vectorFiles.map(
    async (name) =>
      JSON.parse(await readFile(`conformance/vectors/${name}.json`, "utf8")) as {
        id: string;
        spec: string[];
        rules: RegistryV2["rules"];
        profiles?: string[];
        expected: Record<string, unknown>;
      }[],
  ),
);
const today = "2025-08-01";
const registry: RegistryV2 = { schemaVersion: "ebb.registry.v2", ecosystem: "npm", rules: fixtures[0]![0]!.rules };

test("all authored vectors validate and cite every matching, event and prediction requirement", async () => {
  const ajv = new Ajv2020();
  for (const name of ["rule", "prediction"]) ajv.addSchema(await readJson(`schemas/lifecycle/${name}.schema.json`));
  const validate = ajv.compile(await readJson("conformance/vector.schema.json"));
  const { get } = await lifecycleValidators();
  const validateDocument = get("document");
  const ids = new Set<string>();
  for (const name of ["matching", "events", "predictions"]) {
    const records = fixtures.flat();
    const spec = await readFile(`docs/spec/${name}.md`, "utf8");
    const headings = [...spec.matchAll(/^### (ELF-[A-Z]+-\d+)$/gm)].map(([, id]) => id);
    for (const id of headings)
      assert.ok(
        records.some((record) => record.spec.includes(id!)),
        id,
      );
  }
  for (const records of fixtures) {
    assert.ok(validate(records), JSON.stringify(validate.errors));
    for (const { id, rules } of records) {
      assert.ok(!ids.has(id), id);
      ids.add(id);
      const ecosystem = rules[0]?.ecosystem ?? "npm";
      const document = { schemaVersion: registry.schemaVersion, ecosystem, rules };
      assert.ok(validateDocument(document), JSON.stringify(validateDocument.errors));
      const reviewedThrough = rules.reduce(
        (day, { provenance }) => (provenance.reviewedAt > day ? provenance.reviewedAt : day),
        today,
      );
      assert.deepEqual(await checkProducer(document, reviewedThrough), [], id);
    }
  }
  assert.equal(validate([{ id: "missing-fields" }]), false);
  const { profiles, expected, ...replacement } = fixtures.at(-1)![0]!;
  assert.equal(validate([{ ...replacement, expected }]), false, "replacement answer needs the profile");
  const { replacements: _replacements, ...coreAnswer } = expected;
  assert.equal(validate([{ ...replacement, profiles, expected: coreAnswer }]), false, "profile needs its answer");
});

test("producer reports invalid documents, unique IDs, HTTPS, matching schemes, real dates and future-event constraints", async () => {
  assert.deepEqual(await checkProducer(registry, today), []);
  const $schema = "https://velella.sh/ebb/schemas/lifecycle/document.schema.json";
  assert.deepEqual(await checkProducer({ ...registry, $schema }, today), []);
  assert.match(
    (await checkProducer({ ...registry, $schema: "https://example.test/other" }, today)).join("\n"),
    /ELF-DIST-01/,
  );
  assert.match((await checkProducer(null, today)).join("\n"), /ELF-DIST-01/);
  const original = registry.rules[0]!;
  assert.match(
    (await checkProducer({ ...registry, rules: [original, original] }, today)).join("\n"),
    /ELF-RULE-02.*duplicated/,
  );
  for (const [overrides, reason] of [
    [{ sources: [{ ...original.sources[0], url: "http://example.test/" }] }, /ELF-EVIDENCE-01.*example\.ended.*https/i],
    [{ sources: [{ ...original.sources[0], url: "https://?" }] }, /ELF-EVIDENCE-01.*example\.ended.*https/i],
    [{ vers: "vers:maven/>=1.0.0|<2.0.0" }, /ELF-RULE-02.*example\.ended.*scheme/],
    [{ deadline: "2025-02-30" }, /ELF-EVENT-01.*example\.ended.*valid date/],
    [{ deadline: "2030-01-01" }, /ELF-EVENT-01.*example\.ended.*future deadline/],
    [{ event: "scheduled-end-of-life", deadline: undefined }, /ELF-EVENT-02.*example\.ended.*deadline/],
  ] as const) {
    const document = JSON.parse(JSON.stringify({ ...registry, rules: [{ ...original, ...overrides }] }));
    assert.match((await checkProducer(document, today)).join("\n"), reason);
  }
});

test("the producer accepts every registry at its latest review day", async () => {
  for (const path of await registryPaths()) {
    const document = JSON.parse(await readFile(path, "utf8")) as RegistryV2;
    const reviewedThrough = document.rules.reduce((day, rule) => {
      const reviewed = rule.provenance.reviewedAt;
      return reviewed > day ? reviewed : day;
    }, "2000-01-01");
    assert.deepEqual(await checkProducer(document, reviewedThrough), [], path);
  }
});
