import assert from "node:assert/strict";
import { test } from "node:test";
import { check } from "../../src/index.js";
import { auditSuccessors, successorKinds } from "../../tools/successors-audit.js";
import { rule } from "../coverage-report/fixture.js";

test("includes each text-only rule, classifies explicit suggestions, and preserves ambiguity", () => {
  const values = [
    "npm install example",
    "Nodejs 24 or later",
    "apps.example.io/v1 Ingress",
    "Switch to Managed Example service",
    "No supported replacement",
    "Follow the current upstream recommendations",
  ];
  const rules = values.map((replacement, i) => rule(String(i), { replacement }));
  rules.push(
    rule("structured", {
      replacement: "Already structured",
      replacements: [{ purl: "pkg:npm/demo", name: "Demo", kind: "successor" }],
    }),
  );
  rules.push(rule("without"));
  const report = auditSuccessors(rules);
  assert.equal(report.rules, 8);
  assert.equal(report.textOnly, 6);
  assert.deepEqual(Object.values(report.ecosystems), [{ rules: 8, textOnly: 6 }]);
  assert.deepEqual(
    report.rows.map(({ classification }) => classification),
    [...successorKinds],
  );
  assert.deepEqual(report, auditSuccessors([...rules].reverse()));
});

test("runtime upgrade targets survive matching at the source branch's cutoff", () => {
  const cases = [
    ["python", "3.9.18", "2026-12-03", "python.runtime.eol-3.9-and-older", "vers:pypi/>=3.11|<3.12"],
    ["python", "3.10.14", "2026-12-03", "python.runtime.eol-3.10-and-older", "vers:pypi/>=3.11|<3.12"],
    ["python", "3.11.0", "2027-10-31", "python.runtime.eol-3.11", "vers:pypi/>=3.12|<3.13"],
    ["python", "3.12.0", "2028-10-31", "python.runtime.eol-3.12", "vers:pypi/>=3.13|<3.14"],
    ["python", "3.13.0", "2029-10-31", "python.runtime.eol-3.13", "vers:pypi/>=3.14|<3.15"],
    ["python", "3.14.0", "2030-10-31", "python.runtime.eol-3.14", "vers:pypi/>=3.15|<3.16"],
    ["bun", "0.8.1", "2026-12-03", "deno.bun.runtime.eol-0.x", "vers:semver/1.4.5"],
    ["bun", "1.0.36", "2026-12-03", "deno.bun.runtime.eol-1.0", "vers:semver/1.4.5"],
  ] as const;

  for (const [component, version, date, ruleId, vers] of cases) {
    const purl = `pkg:generic/${component}`;
    const matches = check(purl, version, date).matches;
    const [target] = matches.find((entry) => entry.ruleId === ruleId)?.replacements ?? [];
    assert.equal(target?.purl, purl, ruleId);
    assert.equal(target?.kind, "upgrade", ruleId);
    assert.equal(target?.vers, vers, ruleId);
  }
  assert.deepEqual(check("pkg:generic/bun", "1.4.5", "2026-12-03").matches, []);
});
