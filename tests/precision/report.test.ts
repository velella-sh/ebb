import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import test from "node:test";
import { toolWorkspace } from "../tool-workspace.js";
import type { Report } from "../../tools/precision/report.js";

test("offline audit records unavailable evidence and reuses the weekly sample", (t) => {
  const { read, write, run, cwd } = toolWorkspace(t);
  const registry = JSON.parse(readFileSync("registry/android.json", "utf8"));
  registry.rules = registry.rules.slice(0, 1);
  const rule = registry.rules[0];
  write("registry/android.json", JSON.stringify(registry));
  write(
    "tools/rule-checks/evidence.json",
    JSON.stringify({ captures: [{ url: rule.sources[0].url, sha256: "a".repeat(64), body: "no evidence" }] }),
  );
  const result = run("precision/report");
  assert.equal(result.status, 0, result.stderr);
  const [name] = readdirSync(cwd + "/metrics/precision");
  const report: Report = JSON.parse(read("metrics/precision/" + name));
  const group = report.groups.find((g) => g.ids.includes(rule.id));
  assert.deepEqual(group?.unverified, [rule.id]);
  assert.equal(group.precision, 0);
  write("tools/rule-checks/evidence.json", "invalid");
  assert.equal(run("precision/report").status, 0);
});
