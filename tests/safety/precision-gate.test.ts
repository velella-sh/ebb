import assert from "node:assert/strict";
import { test } from "node:test";
import { holdAdditions } from "../../tools/safety/precision-gate.js";
import { summarize } from "../../tools/precision/report.js";
test("only new rules of a low precision importer are held after calibration", () => {
  const reports = Array.from({ length: 5 }, (_, i) => ({
    date: String(i),
    seed: String(i),
    groups: [
      summarize(
        "low",
        2,
        new Map([
          ["a", i === 4 ? "unverified" : "agree"],
          ["b", "agree"],
        ]),
      ),
    ],
  }));
  const candidate = {
    batch: { added: [{ id: "new" }], changed: [{ id: "old" }], removed: [] },
    carried: { added: 0 },
  } as unknown as Parameters<typeof holdAdditions>[2];
  holdAdditions(reports.slice(0, 4), "low", candidate);
  holdAdditions(reports, "other", candidate);
  assert.equal(candidate.batch.added.length, 1);
  holdAdditions(reports, "low", candidate);
  assert.equal(candidate.batch.added.length, 0);
  assert.equal(candidate.carried.added, 1);
  assert.equal(candidate.batch.changed.length, 1);

  const claimCandidate = {
    batch: { added: [], changed: [], removed: [] },
    supportContext: { added: [{ id: "new-claim" }], changed: [] },
    carried: { added: 0 },
  } as unknown as Parameters<typeof holdAdditions>[2];
  holdAdditions(reports, "low", claimCandidate);
  assert.equal(claimCandidate.supportContext!.added.length, 0);
  assert.equal(claimCandidate.carried.added, 1);
});

import { precisionGate } from "../../tools/safety/precision-gate.js";
import { precisionSwitch } from "../../tools/precision/route.js";
import { nextSwitch } from "../../tools/safety/switches.js";

test("the absolute floor applies immediately and clean runs cannot override it", () => {
  const audit = (n: number) => ({
    date: "2026-12-19",
    seed: "test",
    groups: [
      summarize(
        "demo",
        100,
        new Map(Array.from({ length: 100 }, (_, i) => [String(i), i < n ? "agree" : "unverified"] as const)),
      ),
    ],
  });
  assert.equal(precisionGate([audit(90)], "demo")?.paused, false);
  const low = [audit(89)];
  let state = precisionSwitch(low, "demo");
  for (let i = 0; i < 3; i++) state = precisionSwitch(low, "demo", nextSwitch(state, "2026-12-20", true));
  assert.equal(state?.status, "off");
  assert.equal(precisionGate([...Array(4).fill(audit(100)), audit(95)], "demo")?.paused, true);
});
