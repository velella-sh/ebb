import assert from "node:assert/strict";
import { test } from "node:test";
import { check, supportedVersions } from "../../src/index.js";

const asOf = "2026-12-05";

for (const [purl, version, line, endDate] of [
  ["pkg:docker/library/postgres", "12.5", "12.x", "2024-11-21"],
  ["pkg:generic/kubernetes", "1.27.3", "1.27", "2024-07-16"],
  ["pkg:generic/amazon-eks", "1.27.3", "1.27", "2025-07-24"],
  ["pkg:generic/google-gke", "1.28.4", "1.28", "2026-01-09"],
] as const) {
  test(`${purl} ${version} returns its archived line date`, () => {
    const matches = check(purl, version, { asOf }).matches;
    assert.ok(matches.length > 0);
    assert.deepEqual([...new Set(matches.map(({ date }) => date))], [endDate]);
    assert.equal(supportedVersions(purl, { asOf }).lines.find(({ id }) => id === line)?.endDate, endDate);
  });
}

test("Kubernetes release history leaves an unlisted line undated", () => {
  const matches = check("pkg:generic/kubernetes", "1.1.0", { asOf }).matches;
  assert.equal(matches.length, 1);
  assert.equal(matches[0]?.date, null);
});
