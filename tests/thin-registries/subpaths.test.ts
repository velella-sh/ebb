import assert from "node:assert/strict";
import { test } from "node:test";
import { registryRules } from "../../tools/rules/rule-cases.js";

const knownPairs = new Map([
  ["pkg:npm/request vers:npm/*", ["npm.package.request.deprecated", "osv.npm.request"]],
  ["pkg:pypi/pycrypto vers:pypi/*", ["osv.pypi.pycrypto", "python.package.pycrypto.obsolete"]],
]);

test("no new rule duplicates a PURL and range across registry files", async () => {
  const byPair = new Map<string, { ecosystem: string; id: string }[]>();
  for (const { purl, vers, ecosystem, id } of await registryRules(process.cwd())) {
    const key = `${purl} ${vers}`;
    const previous = byPair.get(key) ?? [];
    previous.push({ ecosystem, id });
    byPair.set(key, previous);
  }
  for (const [key, entries] of byPair) {
    if (new Set(entries.map(({ ecosystem }) => ecosystem)).size < 2) continue;
    assert.deepEqual(entries.map(({ id }) => id).sort(), knownPairs.get(key), key);
  }
});
