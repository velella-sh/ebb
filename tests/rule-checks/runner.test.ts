import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import type { RegistryV2Rule } from "../../src/registry.js";
import { readGateEvidence } from "../../tools/rule-checks/machine/recording.js";
import { runnerClaim } from "../../tools/rule-checks/machine/runner.js";

test("runner claims need the notice to name the label, its day and every replacement", async () => {
  const { rules }: { rules: RegistryV2Rule[] } = JSON.parse(await readFile("registry/github-actions.json", "utf8"));
  const captures = new Map((await readGateEvidence(".")).captures.map((c) => [c.url, c]));
  const removed = rules.filter((r) => r.purl.startsWith("pkg:generic/github-runner/") && r.event === "removed");
  assert.equal(removed.length, 12);
  for (const rule of rules.filter((r) => r.event === "scheduled-end-of-life" && r.purl.includes("github-runner/")))
    assert.equal(runnerClaim(rule, captures)?.date, true, rule.id);
  for (const rule of removed) assert.equal(runnerClaim(rule, captures)?.date, true, rule.id);
  const rule = removed.find((r) => r.id === "github-actions.runner.windows-2019")!;
  assert.equal(runnerClaim({ ...rule, deadline: "2025-07-01" }, captures)?.date, false);
  const invented = { purl: "pkg:generic/github-runner/windows-2030", name: "windows-2030", kind: "successor" as const };
  assert.match(runnerClaim({ ...rule, replacements: [invented] }, captures)?.reason ?? "", /windows-2030/u);
  assert.equal(runnerClaim({ ...rule, purl: "pkg:generic/github-runner/windows-2030" }, captures), undefined);
});
