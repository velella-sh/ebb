import assert from "node:assert/strict";
import { test } from "node:test";
import { registryRules } from "../../tools/rule-cases.js";

const knownPairs = new Map([
  ["pkg:npm/request vers:npm/*", ["npm.package.request.deprecated", "osv.npm.request"]],
  ["pkg:pypi/pycrypto vers:pypi/*", ["osv.pypi.pycrypto", "python.package.pycrypto.obsolete"]],
  [
    "pkg:generic/amazon-eks vers:semver/>=1.33.0|<1.34.0",
    ["kubernetes.amazon-eks.1-33", "terraform.eks.end-of-support-1.33"],
  ],
  [
    "pkg:generic/amazon-eks vers:semver/>=1.32.0|<1.33.0",
    ["kubernetes.amazon-eks.1-32", "terraform.eks.end-of-support-1.32"],
  ],
  [
    "pkg:generic/amazon-eks vers:semver/>=1.31.0|<1.32.0",
    ["kubernetes.amazon-eks.1-31", "terraform.eks.end-of-support-1.31"],
  ],
  [
    "pkg:generic/amazon-eks vers:semver/<1.31.0",
    ["kubernetes.amazon-eks.1-30-and-older", "terraform.eks.end-of-life-1.30-and-older"],
  ],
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
