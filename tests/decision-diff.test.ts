import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { decisionDiff, type DecisionDiffOptions, type DecisionDiffDocument } from "../src/index.js";

const { input } = JSON.parse(readFileSync("tests/conformance/decision-diff/cases.json", "utf8")) as {
  input: Omit<DecisionDiffOptions, "snapshots"> & {
    snapshots: { from: DecisionDiffDocument; to: DecisionDiffDocument };
  };
};
const { from: old, to: extended } = input.snapshots;
const run = (overrides: Partial<DecisionDiffOptions> = {}) => decisionDiff({ ...input, ...overrides });
const empty: DecisionDiffDocument = { ...old, rules: [] };

describe("decisionDiff", () => {
  it("shows an extension that cancels the old deadline", () => {
    const result = run();
    assert.equal(result.evaluations.toDateFromData.outcome, "end-of-life");
    assert.equal(result.evaluations.toDateToData.outcome, "scheduled");
    assert.equal(result.effect, "combined");
    assert.equal(result.interaction, true);
    assert.deepEqual(
      result.ruleChanges.changed[0]?.changes.map((change) => change.field),
      ["deadline", "sources"],
    );
  });

  it("separates time, data and neither", () => {
    assert.equal(run({ snapshots: { from: old, to: old } }).effect, "time-only");
    assert.equal(run({ to: input.from }).effect, "data-only");
    assert.equal(run({ to: input.from, snapshots: { from: old, to: old } }).effect, "unchanged");
    assert.equal(run({ snapshots: { from: extended, to: extended } }).effect, "unchanged");
  });

  it("is symmetric when the inputs are reversed", () => {
    const forward = run();
    const reversed = run({ from: input.to, to: input.from, snapshots: { from: extended, to: old } });
    assert.equal(reversed.effect, forward.effect);
    assert.equal(reversed.interaction, forward.interaction);
    assert.deepEqual(reversed.reasons, forward.reasons);
  });

  it("does not name a cause when a snapshot lost the evidence", () => {
    const result = run({ snapshots: { from: old, to: empty } });
    assert.equal(result.effect, "indeterminate");
    assert.equal(result.evaluations.toDateToData.outcome, "unknown");
    assert.deepEqual(result.reasons, ["missing-coverage", "evidence-removed"]);
  });

  it("keeps a renamed rule and a source-only revision out of the decision", () => {
    const rule = old.rules[0]!;
    const renamed = { ...old, rules: [{ ...rule, id: `${rule.id}.renamed`, renamedFrom: rule.id }] };
    const moved = run({ to: input.from, snapshots: { from: old, to: renamed } });
    assert.equal(moved.effect, "unchanged");
    assert.deepEqual(moved.ruleChanges.renamed, [{ from: rule.id, to: `${rule.id}.renamed` }]);
    const resourced = { ...old, rules: [{ ...rule, sources: extended.rules[0]!.sources }] };
    const revised = run({ to: input.from, snapshots: { from: old, to: resourced } });
    assert.equal(revised.effect, "unchanged");
    assert.deepEqual(revised.reasons, ["evidence-revised-only"]);
  });

  it("rejects a bad day and never substitutes current data for a missing snapshot", () => {
    assert.throws(() => run({ from: "June" }), /not a date/);
    assert.throws(() => run({ snapshots: { from: old, to: "1999.01.01" } }), /not in/);
  });

  it("reads the bundled snapshot and pins a requested context", () => {
    const result = run({
      purl: "pkg:npm/request",
      version: "2.88.2",
      context: { distribution: "debian" },
      snapshots: { from: "bundled", to: "bundled" },
    });
    assert.equal(result.effect, "unchanged");
    assert.equal(result.snapshots.from.verification, "bundled");
    assert.equal(result.query.context?.distribution, "debian");
    assert.ok(result.evaluations.fromDateFromData.layers?.length);
  });
});
