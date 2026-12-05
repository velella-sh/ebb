import assert from "node:assert/strict";
import { test } from "node:test";
import { check, supportedVersions } from "../../src/index.js";

const asOf = "2026-12-05";

for (const [purl, version, line, endDate] of [
  ["pkg:docker/library/postgres", "12.5", "12.x", "2024-11-21"],
  ["pkg:generic/kubernetes", "1.27.3", "1.27", "2024-07-16"],
  ["pkg:generic/amazon-eks", "1.27.3", "1.27", "2025-07-24"],
  ["pkg:generic/google-gke", "1.27.3", "1.27", "2025-06-14"],
  ["pkg:generic/google-gke", "1.28.4", "1.28", "2026-01-09"],
  ["pkg:generic/amzn", "2018.03", "2018.3", "2023-12-31"],
  ["pkg:docker/library/python", "3.9.9", "3.9", "2025-10-31"],
  ["pkg:docker/library/zookeeper", "3.6.1", "3.6", "2022-12-30"],
  ["pkg:docker/library/zookeeper", "3.7.2", "3.7", "2024-02-02"],
  ["pkg:docker/library/traefik", "2.11.4", "2.11", "2026-09-07"],
  ["pkg:generic/azure-app-service/java", "7.0.0", "7.x", "2022-07-29"],
  ["pkg:generic/azure-app-service/python", "3.8.1", "3.8", "2024-10-01"],
  ["pkg:generic/azure-app-service/python", "3.9.1", "3.9", "2025-10-01"],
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

test("RHEL point-release date takes precedence for 7.8", () => {
  const match = (version: string) =>
    check("pkg:generic/rhel", version, { asOf }).matches.find(
      ({ ruleId }) => ruleId === "container.host-rhel.eol-7-and-older",
    );
  assert.equal(match("7.8.0")?.date, "2020-09-30");
  assert.equal(match("7.9.0")?.date, "2024-06-30");
});
