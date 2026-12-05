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
  ["pkg:docker/library/couchdb", "3.3.3", "3.3", "2025-05-06"],
  ["pkg:generic/azure-app-service/java", "7.0.0", "7.x", "2022-07-29"],
  ["pkg:generic/azure-app-service/dotnet", "3.0.3", "3.0", "2020-03-03"],
  ["pkg:generic/azure-app-service/dotnet", "3.1.32", "3.1", "2022-12-13"],
  ["pkg:generic/azure-app-service/dotnet", "5.0.17", "5.0", "2022-05-10"],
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

test("both AKS identities use Microsoft's archived LTS dates", () => {
  for (const purl of ["pkg:generic/azure-aks", "pkg:generic/azure-kubernetes-service"]) {
    assert.equal(check(purl, "1.27.3", { asOf }).matches[0]?.date, "2025-07-31");
    assert.equal(check(purl, "1.28.4", { asOf }).matches[0]?.date, "2026-02-28");
    assert.equal(check(purl, "1.26.0", { asOf }).matches[0]?.date, null);
  }
});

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

test("Ubuntu image and host checks use the vendor's exact standard-support dates", () => {
  const end = (purl: string, version: string, ruleId: string) =>
    check(purl, version, { asOf }).matches.find((match) => match.ruleId === ruleId)?.date;
  const image = "container.ubuntu.eol-20.04-and-older";
  const host = "container.host-ubuntu.eol-22.04-and-older";
  assert.equal(end("pkg:docker/library/ubuntu", "19.10", image), "2020-07-17");
  assert.equal(end("pkg:docker/library/ubuntu", "20.04.1", image), "2025-05-29");
  assert.equal(end("pkg:docker/library/ubuntu", "16.04", image), null);
  assert.equal(end("pkg:docker/library/ubuntu", "20.10", image), undefined);
  assert.equal(end("pkg:generic/ubuntu", "21.10", host), "2022-07-14");
  assert.equal(end("pkg:generic/ubuntu", "22.04", host), undefined);
});

test("Couchbase and Drupal image checks distinguish old release lines", () => {
  assert.equal(check("pkg:docker/library/couchbase", "7.1.6", { asOf }).matches[0]?.date, "2025-08-01");
  assert.equal(check("pkg:docker/library/couchbase", "7.2.9", { asOf }).matches[0]?.date, "2026-08-01");
  assert.equal(check("pkg:docker/library/couchbase", "7.6.0", { asOf }).matches[0], undefined);
  assert.equal(check("pkg:docker/library/drupal", "9.5.0", { asOf }).matches[0]?.date, "2023-11-01");
  assert.equal(check("pkg:docker/library/drupal", "10.5.8", { asOf }).matches[0]?.date, "2026-07-01");
  assert.equal(check("pkg:docker/library/drupal", "10.6.0", { asOf }).matches[0], undefined);
});

test("phpMyAdmin uses the security deadline when the vendor lists a separate date", () => {
  const match = (version: string) => check("pkg:docker/library/phpmyadmin", version, { asOf }).matches[0];
  assert.equal(match("4.0.10")?.date, "2017-04-01");
  assert.equal(match("4.8.5")?.date, "2019-06-04");
  assert.equal(match("4.9.0"), undefined);
});

test("rolling Rust and Dart support dates start with the documented stable-only policy", () => {
  const match = (runtime: string, version: string) => check(`pkg:generic/${runtime}`, version, { asOf }).matches[0];
  assert.equal(match("rust", "1.95.0")?.date, "2026-05-28");
  assert.equal(match("rust", "1.98.1")?.date, "2026-10-01");
  assert.equal(match("rust", "1.87.0")?.date, null);
  assert.equal(match("dart", "2.18.6")?.date, "2023-01-24");
  assert.equal(match("dart", "2.19.6")?.date, "2023-05-10");
  assert.equal(match("dart", "2.15.0")?.date, null);
});
