import assert from "node:assert/strict";
import { test } from "node:test";
import { nodeDeprecationClaim, nodeDeprecationNames } from "../../tools/rule-checks/machine/node-deprecation.js";
import { matchingRules, registryRules } from "../../tools/rules/rule-cases.js";

const releases = JSON.stringify(
  [
    ["20.13.0", "2024-05-07"],
    ["21.0.0", "2023-10-17"],
    ["22.0.0", "2024-04-24"],
    ["23.0.0", "2024-10-16"],
  ].map(([version, date]) => ({ version: `v${version}`, date })),
);
const page = (rows: [string, string][]) =>
  `<h4>DEP0180: <code>fs.Stats</code> constructor<span></span></h4><table><tbody>${rows
    .map(([version, change]) => `<tr><td>${version}<td><p>${change}`)
    .join("")}</table><p>Use <code>fs.stat()</code>.</section>`;

test("a Node.js DEP entry proves the range, its gaps, the date and the successor", async () => {
  const rule = (await registryRules(".")).find(({ id }) => id === "nodejs.symbol.fs.stats")!;
  const captures = (rows: [string, string][]) =>
    new Map([
      [rule.sources[0]!.archiveUrl!, { body: page(rows) }],
      [rule.sources[1]!.archiveUrl!, { body: releases }],
    ]);
  const history: [string, string][] = [
    ["v22.0.0", "Runtime deprecation."],
    ["v20.13.0", "Documentation-only deprecation."],
  ];
  assert.equal(nodeDeprecationClaim(rule, captures(history))?.date, true);
  assert.equal(nodeDeprecationClaim({ ...rule, deadline: "2024-05-07" }, captures(history))?.date, false);
  assert.equal(nodeDeprecationClaim({ ...rule, vers: "vers:semver/>=20.13.0" }, captures(history)), undefined);
  // A lone backport says nothing about later lines.
  assert.equal(nodeDeprecationClaim(rule, captures(history.slice(1))), undefined);
  assert.equal(nodeDeprecationClaim(rule, captures([...history, ["v23.0.0", "End-of-Life."]])), undefined);
  const replacements = [{ purl: "pkg:generic/nodejs/fs.stat", name: "fs.stat()", kind: "alternative" as const }];
  assert.equal(nodeDeprecationNames({ ...rule, replacements }, replacements[0]!.purl, captures(history)), true);
});

test("a symbol case is judged only by rules that name the symbol", async () => {
  const rules = await registryRules(".");
  const match = (version: string) => matchingRules(rules, "pkg:github/nodejs/node", version, undefined, "fs.Stats");
  assert.deepEqual(match("20.13.0"), ["nodejs.symbol.fs.stats"]);
  assert.deepEqual(match("21.0.0"), []);
});
