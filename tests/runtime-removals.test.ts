import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { registryRules } from "../tools/rules/rule-cases.js";

interface Item {
  runtime: string;
  release: string;
  item: string;
  rules?: string[];
  excluded?: string;
  pending?: string;
}

test("every listed runtime removal has a removal rule, an exclusion or a pending reason", async () => {
  const root = new URL("../../", import.meta.url).pathname;
  const { items } = JSON.parse(await readFile(`${root}metrics/coverage/runtime-removals.json`, "utf8")) as {
    items: Item[];
  };
  const rules = new Map((await registryRules(root)).map((rule) => [rule.id, rule]));
  assert.deepEqual(new Set(items.map(({ runtime }) => runtime)), new Set(["nodejs", "python", "java"]));
  for (const { runtime, item, rules: ids, excluded, pending } of items) {
    assert.equal([ids?.length, excluded, pending].filter(Boolean).length, 1, `${runtime}: ${item} needs one outcome`);
    for (const id of ids ?? []) assert.equal(rules.get(id)?.event, "removed", `${runtime}: ${item} names ${id}`);
  }
});
