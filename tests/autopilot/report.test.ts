import assert from "node:assert/strict";
import { test } from "node:test";
import { counts, weekly } from "../../tools/autopilot/report.js";
test("sum only numeric activity without issue text", () => {
  assert.deepEqual(
    weekly("2026-12-07", [{ ...counts(), labels: 2 }, Object.assign(counts(), { labels: 1, body: "private" })]),
    { weekStartingUTC: "2026-12-07", ...counts(), labels: 3 },
  );
});
