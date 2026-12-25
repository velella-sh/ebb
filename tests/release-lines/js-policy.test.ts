import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

import { check } from "../../src/index.js";

type Item = {
  purl: string;
  policy: string | null;
  lines: { line: string; end: string | null; ruleId?: string }[];
};
const { items, measuredAt } = JSON.parse(readFileSync("metrics/coverage/js-release-lines.json", "utf8")) as {
  items: Item[];
  measuredAt: string;
};

test("every recorded JavaScript release line has its rule or a recorded absent policy", () => {
  assert.equal(items.length, 5);
  for (const { purl, policy, lines } of items) {
    assert.ok(lines.length > 0, purl);
    for (const { line, ruleId } of lines) {
      assert.equal(ruleId !== undefined, policy !== null, `${purl} ${line}`);
      if (!ruleId) continue;
      const version = line.includes(".") ? `${line}.0` : `${line}.0.0`;
      const { matches } = check(purl, version, { asOf: measuredAt });
      assert.ok(
        matches.some((match) => match.ruleId === ruleId),
        `${purl}@${version}`,
      );
    }
  }
});
