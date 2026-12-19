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
});
