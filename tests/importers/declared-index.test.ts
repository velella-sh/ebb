import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { basename } from "node:path";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { buildDataBundle } from "../../src/data-bundle.js";
import { purlIdentity } from "../../src/purl.js";
import { isIsoDate } from "../../src/registry.js";
import { defaultRuleFiles } from "../../src/rule-lint.js";
import type { DeclaredIndexEntry } from "../../tools/importers/declared-index.js";

test("the reviewed declarations index starts with Ebb and validates separately from lifecycle rules", async () => {
  const indexPath = "registry/declared.json";
  const document = JSON.parse(await readFile(indexPath, "utf8")) as { entries: DeclaredIndexEntry[] };
  const schema = JSON.parse(await readFile("schemas/declared.v1.schema.json", "utf8"));
  const validate = new Ajv2020().compile(schema);
  assert.ok(validate(document), JSON.stringify(validate.errors));
  assert.equal(document.entries[0]?.component, "pkg:npm/%40velella/ebb");
  assert.equal(document.entries[0]?.validation, "valid");
  const identities = document.entries.map(({ component }) => component);
  assert.equal(new Set(identities).size, identities.length);
  for (const { component, checkedAt, nextEnd } of document.entries) {
    assert.equal(purlIdentity(component), component);
    assert.ok(isIsoDate(checkedAt));
    assert.ok(nextEnd === null || (isIsoDate(nextEnd) && nextEnd >= checkedAt));
  }
  assert.ok((await defaultRuleFiles()).every((path) => basename(path) !== basename(indexPath)));
  const bundle = await buildDataBundle({ createdAt: "2026-12-03T00:00:00Z", minimumEbbVersion: "0.2.0" });
  assert.equal(bundle.files[indexPath], undefined);
  assert.equal(
    bundle.manifest.files.some(({ path }) => path === indexPath),
    false,
  );
});
