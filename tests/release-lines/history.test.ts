import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { Ajv2020 } from "ajv/dist/2020.js";
import { lookupProduct } from "../../src/lookup.js";
import { releaseHistoryFor, type ReleaseHistoryLine } from "../../src/release-history.js";
import { releaseLineFromVers } from "../../src/rule-versions.js";
import { defaultRuleFiles } from "../../src/rule-lint.js";
import { isComponentRule, validateRegistryV2 } from "../../src/registry.js";
import { buildHistoryLines, mapCoveredProducts } from "../../tools/importers/release-history.js";

const json = (path: string) => JSON.parse(readFileSync(path, "utf8"));

test("the history table validates and covers the reviewed catalog overlap", async () => {
  const ajv = new Ajv2020({ allErrors: true });
  for (const name of ["release-metadata", "release-history"]) {
    ajv.addSchema(json(`schemas/${name}.v1.schema.json`));
  }
  const validate = ajv.getSchema("https://github.com/velella-sh/ebb/schemas/release-history.v1.schema.json");
  assert.ok(validate);
  const dataset = json("registry/tables/release-history.json");
  assert.ok(validate(dataset), JSON.stringify(validate.errors));
  const rules = (await defaultRuleFiles())
    .flatMap((file) => validateRegistryV2(readFileSync(file, "utf8")).rules)
    .filter(isComponentRule);
  const { mapped } = mapCoveredProducts(
    json("tools/coverage/endoflife-products.json"),
    json("registry/aliases.json").aliases,
    rules,
    json("tools/importers/release-history-sources.json"),
  );
  for (const product of dataset.products) {
    assert.deepEqual(product.purls, mapped.get(product.id), product.id);
    mapped.delete(product.id);
    assert.equal(
      new Set(product.history.lines.map(({ id }: ReleaseHistoryLine) => id)).size,
      product.history.lines.length,
    );
  }
  assert.equal(mapped.size, 0, [...mapped.keys()].join(", "));
});

test("stable versions sort numerically and keep distinct major and minor lines", () => {
  assert.deepEqual(buildHistoryLines(["1", "1.10.3", "1.9.4", "1.10.11", "2.0.0-beta.1", "2.0.1", "2.1.0"], 2), [
    { id: "1.0", first: "1", latest: "1" },
    { id: "1.9", first: "1.9.4", latest: "1.9.4" },
    { id: "1.10", first: "1.10.3", latest: "1.10.11" },
    { id: "2.x", first: "2.0.1", latest: "2.1.0" },
  ]);
});

test("release line IDs preserve calendar channels and recognize stable-tagged Godot ranges", () => {
  assert.equal(buildHistoryLines(["25.05"], undefined, "year-month")[0]?.id, "25.05");
  assert.equal(releaseLineFromVers("vers:intdot/>=25.05|<25.6", true)?.id, "25.05");
  assert.equal(releaseLineFromVers("vers:semver/>=4.0.0-stable|<4.1.0-0", true)?.id, "4.0");
  assert.equal(releaseLineFromVers("vers:semver/>=4.0.0-rc.1|<4.1.0-0", true), undefined);
  assert.equal(releaseLineFromVers("vers:semver/>=10.11.0|<10.12.0-0"), undefined);
});

test("lookup adds publication metadata without adding a lifecycle finding", async () => {
  const unruled = await lookupProduct("pkg:gem/rails", "0.5.7");
  assert.equal(unruled.status, "supported");
  assert.deepEqual(unruled.findings, []);
  assert.equal(unruled.versionCommand, "rails --version");
  assert.ok(unruled.history?.lines.some(({ id, latest }) => id === "0.5" && latest === "0.5.7"));

  const ruled = await lookupProduct("pkg:gem/rails", "7.2.0");
  assert.equal(ruled.status, "end-of-life");
  assert.equal(ruled.findings[0]?.ruleId, "ruby.gem.rails-7.2.end-of-life");

  const legacy = await lookupProduct("pkg:npm/request", "2.88.2");
  assert.equal(legacy.status, "deprecated");
  assert.equal(legacy.history, undefined);
  assert.equal(legacy.versionCommand, undefined);
});

test("history is absent before the source snapshot and returns independent results", () => {
  assert.deepEqual(releaseHistoryFor("pkg:gem/rails", "2026-12-19"), {});
  const history = releaseHistoryFor("pkg:gem/rails", "2026-12-20").history;
  assert.ok(history);
  assert.equal(history.lines[0]?.id, "0.5");
  (history.lines as ReleaseHistoryLine[]).pop();
  assert.equal(releaseHistoryFor("pkg:gem/rails", "2026-12-20").history?.lines.length, history.lines.length + 1);
});
