import assert from "node:assert/strict";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { registryV2Issues } from "../../src/registry.js";
import { readJson } from "../schemas/fixtures.js";

test("Java and Kotlin call matchers validate in the rule and registry v2 schemas and at runtime", async () => {
  const ajv = new Ajv2020({ allErrors: true });
  const validateRule = ajv.compile(await readJson("schemas/rule.v2.schema.json"));
  const validateRegistry = ajv.compile(await readJson("schemas/registry.v2.schema.json"));
  const example = await readJson("examples/registry.v2.example.json");
  for (const [language, valid] of [
    ["java", true],
    ["kotlin", true],
    ["unknown", false],
  ] as const) {
    const rule = {
      ...example.rules[0],
      usage: [{ kind: "call", language, module: "com.example.BuildTool", targets: ["configure"] }],
    };
    const registry = { ...example, rules: [rule] };
    assert.equal(validateRule(rule), valid, JSON.stringify(validateRule.errors));
    assert.equal(validateRegistry(registry), valid, JSON.stringify(validateRegistry.errors));
    const issues = registryV2Issues(registry);
    assert.equal(issues.length === 0, valid, issues.join("\n"));
  }
});
