import { strict as assert } from "node:assert";
import { test } from "node:test";
import type { Row } from "../../tools/accuracy/compare.js";
import { planIssues } from "../../tools/accuracy/issues.js";

const row: Row = {
  product: "nodejs",
  cycle: "24",
  field: "eol",
  outcome: "differ",
  ebb: [{ date: "2028-04-30", ruleId: "nodejs.runtime.eol-24", sources: [] }],
  ebbPolicy: "https://nodejs.org/en/about/eol",
  upstream: "2028-04-29",
  upstreamPolicy: "https://nodejs.org/en/about/previous-releases",
};

test("opens one issue for a new difference and remembers closed and open markers", () => {
  const plan = planIssues([row], [], []);
  assert.equal(plan.length, 1);
  assert.match(plan[0]!.body, /2028-04-30.*nodejs\.org/u);
  assert.match(plan[0]!.body, /2028-04-29.*nodejs\.org/u);
  assert.deepEqual(planIssues([row], [], [{ title: plan[0]!.title, body: plan[0]!.body, state: "CLOSED" }]), []);
  const rows = Array.from({ length: 11 }, (_, i) => ({ ...row, cycle: String(i) }));
  assert.equal(planIssues(rows, [], []).length, 10);
  assert.equal(planIssues(rows, [], [{ title: plan[0]!.title, body: plan[0]!.body, state: "OPEN" }]).length, 9);
});
