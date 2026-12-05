import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { officialDocument } from "../../tools/source-independence.js";
import checkConfidence, { allowedConfidence } from "../../tools/rule-checks/confidence.js";
import { runRuleChecks } from "../../tools/rule-checks/index.js";

const sources = [
  { url: "https://nodejs.org/schedule", pointer: "/release/20/eol" },
  { url: "https://nodejs.org/announcements" },
];
const deadline = "2026-04-30";
const provenance = {
  reviewedAt: "2026-04-01",
  reviewers: ["maintainer"],
};
const confirmed = { id: "nodejs.example", sources, deadline, provenance };
const dateCheck = { check: "date-on-source", result: "pass", at: "2026-04-01" };
const primaryOnly = [sources[0]];
const cases = [
  ["Official pointer and two documents", confirmed, "confirmed"],
  [
    "Passing date check",
    { ...confirmed, sources: sources.map(({ url }) => ({ url })), provenance: { ...provenance, checks: [dateCheck] } },
    "confirmed",
  ],
  [
    "Sole publisher documented",
    { ...confirmed, sources: primaryOnly, singleSource: { reason: "sole-publisher", note: "One official schedule." } },
    "confirmed",
  ],
  [
    "No deadline documented",
    {
      ...confirmed,
      deadline: undefined,
      noDeadline: { reason: "vendor-gives-no-date", source: sources[0]?.url, checkedAt: "2026-04-01" },
    },
    "confirmed",
  ],
  ["Inferred date", { ...confirmed, sources: sources.map(({ url }) => ({ url })) }, "likely"],
  [
    "Importer with verified source evidence",
    {
      ...confirmed,
      provenance: { ...provenance, method: "imported", reviewers: ["codex-agent"] },
    },
    "confirmed",
  ],
  ["Missing second document", { ...confirmed, sources: primaryOnly }, "likely"],
  [
    "Two links to the same official document",
    { ...confirmed, sources: [sources[0], { url: "https://nodejs.org/schedule/?utm=weekly#linux" }] },
    "likely",
  ],
  [
    "Most recent date check failed",
    {
      ...confirmed,
      provenance: { ...provenance, checks: [dateCheck, { ...dateCheck, at: "2026-04-02", result: "fail" }] },
    },
    "likely",
  ],
  ["Only a secondary tracker", { ...confirmed, sources: [{ url: "https://endoflife.date/nodejs" }] }, "tentative"],
] as const;

test("the confidence criteria and the reviewer page agree on ten fixtures", async () => {
  const page = await readFile("docs/confidence.md", "utf8");
  for (const [label, rule, level] of cases) {
    assert.equal(allowedConfidence(rule).level, level, label);
    assert.ok(page.includes(`| ${label} | \`${level}\` |`), label);
  }
  assert.equal(officialDocument("https://nodejs.org//?anything#fragment"), "https://nodejs.org");
  assert.equal(officialDocument("http://nodejs.org"), undefined);
  assert.equal(officialDocument("https://foo.endoflife.date/"), undefined);
});

test("the rule runner requires explicit confidence on additions, caps existing rules, and enforces a note", () => {
  const file = "registry/nodejs.json";
  assert.deepEqual(checkConfidence({ file, rule: confirmed, before: confirmed }).issues, []);
  assert.match(checkConfidence({ file, rule: confirmed, before: undefined }).issues[0]?.message ?? "", /Explicit/);

  const unconfirmed = { ...confirmed, sources: primaryOnly, provenance: { ...provenance, reviewers: ["codex-agent"] } };
  const raised = checkConfidence({ file, rule: { ...unconfirmed, confidence: "confirmed" }, before: confirmed });
  assert.match(raised.issues[0]?.message ?? "", /exceeds likely: no second official document/);

  for (const confidence of ["likely", "tentative"]) {
    assert.match(
      checkConfidence({ file, rule: { ...unconfirmed, confidence }, before: confirmed }).issues[0]?.message ?? "",
      /needs a written confidenceNote/,
    );
  }
  assert.deepEqual(
    checkConfidence({
      file,
      rule: { ...unconfirmed, confidence: "likely", confidenceNote: "Only one official document is cited." },
      before: confirmed,
    }).issues,
    [],
  );
});

test("shared registry views cannot raise confidence as independent evidence", () => {
  const mirrored = {
    ...confirmed,
    sources: [
      { url: "https://www.npmjs.com/package/request", pointer: "/latest/end" },
      { url: "https://registry.npmjs.org/request/latest" },
    ],
    singleSource: { reason: "second-source-unavailable", note: "The second URL shows the same registry notice." },
  };
  assert.equal(allowedConfidence(mirrored).level, "likely");
});

test("the changed-rule runner loads the confidence check for a newly added rule", async () => {
  const file = "registry/nodejs.json";
  const rule = { ...confirmed, sources: [] };
  const existing = await runRuleChecks([{ file, rule, before: rule }]);
  assert.deepEqual(existing.issues, []);
  const added = await runRuleChecks([{ file, rule, before: undefined }]);
  const confidence = added.issues.filter(({ message }) => message.startsWith("Explicit confidence"));
  assert.equal(confidence.length, 1);
  assert.equal(confidence[0]?.ruleId, rule.id);
});
