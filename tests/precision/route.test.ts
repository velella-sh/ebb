import assert from "node:assert/strict";
import { test } from "node:test";
import { precisionSwitch, route } from "../../tools/precision/route.js";
import { summarize } from "../../tools/precision/report.js";
import { confidenceOf } from "../../src/confidence.js";
import { registryRules } from "../../tools/rules/rule-cases.js";
import { selectReviews } from "../../tools/sources/reverify.js";
test("disagreements queue unchanged claims and trip the switch once after consecutive weeks", async () => {
  const [rule, other] = await registryRules(".");
  const before = structuredClone(rule!);
  route(rule!, "2026-01-01");
  assert.equal(confidenceOf(rule!), "tentative");
  assert.equal(rule!.vers, before.vers);
  assert.equal(
    selectReviews(
      [other!, rule!].map((rule) => ({ rule, reviewDue: "2026-01-01" })),
      {},
      "2026-01-02",
      1,
    )[0]?.rule,
    rule,
  );
  const groups = [
    summarize(
      "demo",
      10,
      new Map([[rule!.id, "disagree"], ...Array.from({ length: 9 }, (_, i) => [String(i), "agree"] as const)]),
    ),
  ];
  const reports = ["2026-01-01", "2026-01-08"].map((date) => ({ date, seed: date, groups }));
  assert.equal(precisionSwitch(reports.slice(1), "demo"), undefined);
  const off = precisionSwitch(reports, "demo");
  assert.equal(off?.status, "off");
  assert.equal(precisionSwitch(reports, "demo", off), off);
});
