import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { classifyDates, compare, summarize } from "../../tools/accuracy/compare.js";
import type { Mapping } from "../../tools/accuracy/ebb-side.js";
import { parseProduct, productIds } from "../../tools/accuracy/fetch.js";

test("compares exact days and partial dates without guessing a day", () => {
  const values = (...dates: string[]) => dates.map((date) => ({ date, ruleId: "test", sources: [] }));
  assert.equal(classifyDates(true, values("2025-03-04"), "2025-03-04"), "agree");
  assert.equal(classifyDates(true, values("2025-03"), "2025-03-29"), "agree at coarser precision");
  assert.equal(classifyDates(true, values("2025"), "2025-04-29"), "agree at coarser precision");
  assert.equal(classifyDates(true, values("2025-03"), "2025-04"), "differ");
  assert.equal(classifyDates(true, values("2025-03-04", "2025-03-29"), "2025-03"), "not comparable");
  assert.equal(classifyDates(true, values("2025-03-04"), null), "missing in endoflife.date");
  assert.equal(classifyDates(true, [], "2025-03-04"), "missing in Ebb");
  assert.equal(classifyDates(false, values("2025-03-04"), "2025-03-04"), "not comparable");
  assert.equal(classifyDates(true, values("2025-03-04"), "2025-13"), "not comparable");
});

test("mapped product inventory is complete and replay has stable bytes", () => {
  const mapping = JSON.parse(readFileSync("tools/accuracy/mapping.json", "utf8")) as Record<string, Mapping>;
  const aliases = JSON.parse(readFileSync("registry/aliases.json", "utf8"));
  assert.deepEqual(
    Object.keys(mapping).sort(),
    [...productIds(aliases), "alpine-linux", "debian", "rhel", "ubuntu"].sort(),
  );
  assert.ok(Object.values(mapping).every(({ reason }) => reason.trim().length > 0));
  const products = ["nodejs", "php", "python"].map((id) =>
    parseProduct(id, readFileSync(`tests/fixtures/accuracy/${id}.json`)),
  );
  const snapshot = { fetchedAt: "2026-12-05T00:00:00.000Z", products };
  const one = compare(snapshot, mapping, "2026.12.04", new Map());
  const two = compare({ ...snapshot, products: [...products].reverse() }, mapping, "2026.12.04", new Map());
  assert.equal(JSON.stringify(one), JSON.stringify(two));
  assert.ok(summarize(one.rows).compared > 0);
});
