import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";

import {
  draftRule,
  libraryApiClaim,
  type LibrarySelection,
  SELECTION_PATH,
} from "../../tools/importers/library-api-removals.js";
import { readGateEvidence } from "../../tools/rule-checks/machine/recording.js";
import { registryRules } from "../../tools/rules/rule-cases.js";

describe("library API removals", async () => {
  const selection = JSON.parse(await readFile(SELECTION_PATH, "utf8")) as LibrarySelection;
  const bodies = new Map((await readGateEvidence(".")).captures.map(({ url, body }) => [url, body]));
  const captures = new Map([...bodies].map(([url, body]) => [url, { body }]));
  const rules = new Map((await registryRules(".")).map((rule) => [rule.id, rule]));

  it("confirms every selected release against its pinned source", () => {
    for (const { id } of selection.releases) assert.ok(libraryApiClaim(rules.get(id)!, captures), id);
  });

  it("covers React, Django and pandas", () => {
    assert.deepEqual([...new Set(selection.releases.map(({ purl }) => purl))].sort(), [
      "pkg:npm/react",
      "pkg:npm/react-dom",
      "pkg:pypi/django",
      "pkg:pypi/pandas",
    ]);
  });

  it("refuses a changed range, symbol or date", () => {
    const rule = rules.get("npm.symbol.react-dom.19.removed")!;
    assert.equal(libraryApiClaim({ ...rule, vers: "vers:npm/>=18.0.0" }, captures), undefined);
    assert.equal(libraryApiClaim({ ...rule, usage: rule.usage!.slice(1) }, captures), undefined);
    assert.equal(libraryApiClaim({ ...rule, deadline: "2024-04-25" }, captures), undefined);
  });

  it("refuses a statement the source does not make", () => {
    const release = structuredClone(selection.releases[0]!);
    release.symbols[0]!.quote = "* Removed: `render` in React 18.";
    assert.throws(() => draftRule(selection, release, bodies), /Missing statement/u);
    assert.throws(() => draftRule(selection, selection.releases[0]!, new Map()), /Missing response/u);
  });
});
