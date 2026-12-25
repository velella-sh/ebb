import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { removedSections, runtimeApiClaim, SELECTION_PATH } from "../../tools/importers/runtime-api-removals.js";
import type { RuntimeSelection } from "../../tools/importers/runtime-api-removals.js";
import { readGateEvidence } from "../../tools/rule-checks/machine/recording.js";
import { registryRules } from "../../tools/rules/rule-cases.js";

const selection = JSON.parse(readFileSync(SELECTION_PATH, "utf8")) as RuntimeSelection;

describe("runtime API removals", () => {
  it("reads only the Removed sections of a reStructuredText page", () => {
    const page = "Intro\n=====\nkept_out\n\nRemoved\n-------\nalpha\n\nimp\n^^^\nbeta\n\nOther\n-----\ngamma\n";
    const text = removedSections(page);
    assert.match(text, /alpha[\s\S]*beta/u);
    assert.doesNotMatch(text, /kept_out|gamma/u);
  });

  it("supports every listed rule from the recorded sources and refuses a changed claim", async () => {
    const captures = new Map((await readGateEvidence(".")).captures.map((capture) => [capture.url, capture]));
    const rules = new Map((await registryRules(".")).map((rule) => [rule.id, rule]));
    for (const { id } of selection.releases) {
      const rule = rules.get(id)!;
      assert.ok(runtimeApiClaim(rule, captures), id);
      assert.equal(runtimeApiClaim({ ...rule, deadline: "2000-01-01" }, captures), undefined, id);
      assert.equal(runtimeApiClaim(rule, new Map()), undefined, id);
    }
    const rule = rules.get("python.module.binhex.removed")!;
    const usage = [{ kind: "import" as const, language: "python" as const, module: "os" }];
    assert.equal(runtimeApiClaim({ ...rule, usage }, captures), undefined);
  });
});
