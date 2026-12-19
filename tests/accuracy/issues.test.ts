import { toolWorkspace } from "../tool-workspace.js";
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

test("accuracy CLI skips recorded differences and files only new ones", (t) => {
  const { write, read, run } = toolWorkspace(t);
  const [previous] = planIssues([row], [], []);
  write("metrics/accuracy/triage.json", "[]");
  write("previous", JSON.stringify({ ...previous, state: "CLOSED" }));
  write(
    "gh",
    `#!/bin/sh
case "$1 $2" in
 "api --paginate") /bin/cat previous ;;
 "label list") echo '[]' ;;
 "issue create") echo "$*" >> created; echo https://github.com/test/ebb/issues/7 ;;
 *) exit 1 ;;
esac`,
  );
  write("report", JSON.stringify({ rows: [row, { ...row, cycle: "25" }] }));
  const result = run("accuracy/issues", "report", "test/ebb");
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Opened 1 accuracy/);
  assert.match(read("created"), /25/);
});
