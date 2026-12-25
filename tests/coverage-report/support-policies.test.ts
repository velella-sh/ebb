import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { check } from "../../src/index.js";

const read = async (path: string) => JSON.parse(await readFile(new URL(`../../../${path}`, import.meta.url), "utf8"));

test("every released line has an answer and every ended line is flagged", async () => {
  const { products } = await read("tools/coverage/support-policies.json");
  const history = (await read("registry/tables/release-history.json")).products as {
    id: string;
    history: { lines: { id: string }[] };
  }[];
  for (const [name, product] of Object.entries(products) as [
    string,
    { purl: string; sources: string[]; lines: Record<string, { status: string; end: string | null }> },
  ][]) {
    assert.ok(product.sources.length, name);
    for (const { id } of history.find((entry) => entry.id === name)?.history.lines ?? []) {
      if (name !== "drupal") assert.ok(product.lines[id], `${name} ${id}`);
    }
    for (const [line, { status }] of Object.entries(product.lines)) {
      if (status !== "ended") continue;
      const version = `${line.replace(".x", "")}${line.includes(".") && !line.endsWith(".x") ? ".0" : ".0.0"}`;
      const result = check(product.purl, version, { asOf: "2026-12-25" });
      assert.ok(!["ok", "no-data"].includes(result.status), `${name} ${version}`);
    }
  }
});
