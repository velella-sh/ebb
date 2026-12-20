import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readRegistries } from "../bench/fixtures/scale.js";
import { readPackedIndex } from "../src/packed/packed-index.js";
import { fullRule } from "../src/packed/verdict-rules.js";
import { packRegistry } from "../tools/build/pack-registry.js";

test("verdict rows load without reading evidence, and resolve individual records on demand", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "ebb-verdict-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const document = readRegistries().get("npm")!;
  const registry = {
    ...document,
    rules: document.rules.slice(0, 2).map((rule) => ({ ...rule, title: `Ébb ${rule.title}` })),
  };
  for (const compact of [false, true]) {
    const jsonFile = join(temp, `registry-${compact}.json`);
    const indexFile = join(temp, "index.json");
    const { json, index } = packRegistry(registry, compact);
    writeFileSync(indexFile, index);
    let opens = 0;
    const { rules: rows } = readPackedIndex(indexFile, () => {
      opens++;
      return jsonFile;
    })!;
    assert.equal(opens, 0);
    assert.deepEqual(
      rows.map(({ id }) => id),
      registry.rules.map(({ id }) => id),
    );
    assert.ok(rows.every((rule) => !("sources" in rule) && !("provenance" in rule) && !("migration" in rule)));
    writeFileSync(jsonFile, json);
    assert.deepEqual(fullRule(rows[1]!), registry.rules[1]);
    assert.equal(fullRule(rows[1]!), fullRule(rows[1]!));
    assert.equal(opens, 1);
  }
});
