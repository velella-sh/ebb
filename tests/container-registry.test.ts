import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";

import { validateRegistryV2 } from "../src/registry.js";
import { versContains } from "../src/vers.js";

// Compiled to dist/tests/, two levels below the package root.
const packageRoot = join(import.meta.dirname, "..", "..");

async function rules() {
  return validateRegistryV2(JSON.parse(await readFile(join(packageRoot, "registry/container.json"), "utf8"))).rules;
}

test("container registry has eighty image rules, two Dockerfile rules, and host OS rules with vendor sources", async () => {
  const all = await rules();
  const images = all.filter((rule) => rule.purl.startsWith("pkg:docker/library/"));
  const dockerfile = all.filter((rule) => rule.purl === "pkg:generic/dockerfile");
  const hosts = all.filter((rule) => rule.purl.startsWith("pkg:generic/") && rule.purl !== "pkg:generic/dockerfile");
  assert.equal(images.length, 80);
  assert.equal(dockerfile.length, 2);
  // The distro importers add Alpine and Ubuntu release lines without review, so the count is a floor.
  assert.ok(hosts.length >= 93, `host OS rules were lost: ${hosts.length}`);
  assert.equal(all.length, images.length + dockerfile.length + hosts.length);
  for (const rule of all) {
    assert.ok(rule.sources.every((source) => source.url.startsWith("https://")));
    assert.ok(!rule.sources.some((source) => /endoflife\.date/.test(source.url)), `${rule.id} cites an aggregator`);
  }
  for (const rule of hosts) assert.equal(rule.ecosystem, "container");
});

test("release lines fall on the right side of each range", async () => {
  const byPurl = new Map<string, string[]>();
  for (const rule of (await rules()).filter(
    (item) => item.event !== "scheduled-end-of-life" && item.purl.startsWith("pkg:docker/library/"),
  )) {
    const name = rule.purl.split("/").pop() ?? rule.purl;
    byPurl.set(name, [...(byPurl.get(name) ?? []), rule.vers]);
  }
  const cases: Array<[string, string, boolean]> = [
    ["node", "18.0.0", true],
    ["node", "20.0.0", true],
    ["node", "21.0.0", true],
    ["node", "22.0.0", false],
    ["python", "3.9.0", true],
    ["python", "3.10.0", true],
    ["python", "3.11.0", false],
    ["debian", "10.0.0", true],
    ["debian", "11.0.0", true],
    ["debian", "12.0.0", false],
    ["alpine", "3.17.0", true],
    ["alpine", "3.20.0", true],
    ["alpine", "3.21.0", true],
    ["alpine", "3.22.0", false],
    ["postgres", "11.0.0", true],
    ["postgres", "13.0.0", true],
    ["postgres", "14.0.0", true],
    ["postgres", "15.0.0", false],
    ["mysql", "5.7.0", true],
    ["mysql", "8.0.0", true],
    ["mysql", "8.4.0", false],
    ["ruby", "3.2.0", true],
    ["ruby", "3.3.0", false],
  ];
  for (const [name, version, affected] of cases) {
    const ranges = byPurl.get(name) ?? [];
    assert.equal(
      ranges.some((vers) => versContains(vers, version)),
      affected,
      `${name} ${version}`,
    );
  }
});

test("scheduled image and host lines have low-severity rules for exactly the sourced ranges", async () => {
  const allRules = await rules();
  const scheduled = allRules.filter((rule) => rule.event === "scheduled-end-of-life");
  const pinned: [string, string, string, string][] = [
    ["container.node.eol-22-and-older", "vers:semver/>=22.0.0|<23.0.0", "low", "2027-04-30"],
    ["container.python.eol-3.11-and-older", "vers:semver/>=3.11.0|<3.12.0", "low", "2027-10-31"],
    ["container.ruby.eol-3.3-and-older", "vers:semver/>=3.3.0|<3.4.0", "low", "2027-03-31"],
    ["container.redis.eol-6.2-and-older", "vers:semver/>=6.2.0|<6.3.0", "low", "2027-04-01"],
    ["container.ubuntu.eol-22.04", "vers:semver/>=22.0.0|<22.10.0", "low", "2027-06-01"],
    ["container.debian.eol-12", "vers:semver/>=12.0.0|<13.0.0", "low", "2028-06-30"],
    ["container.host-debian.eol-12", "vers:semver/>=12.0.0|<13.0.0", "low", "2028-06-30"],
    ["container.host-amazon-linux.eol-2023", "vers:semver/>=2023.0.0|<2024.0.0", "low", "2029-06-30"],
    ["container.host-alpine.eol-3.24", "vers:semver/>=3.24.0|<3.25.0", "low", "2028-06-01"],
    ["container.host-alpine.eol-3.23", "vers:semver/>=3.23.0|<3.24.0", "low", "2027-11-01"],
    ["container.host-alpine.eol-3.22", "vers:semver/>=3.22.0|<3.23.0", "low", "2027-05-01"],
    ["container.host-debian.eol-13", "vers:semver/>=13.0.0|<14.0.0", "low", "2030-06-30"],
    ["container.mariadb.eol-10.11", "vers:semver/>=10.11.0|<10.12.0", "low", "2028-02-16"],
    ["container.mariadb.eol-11.4", "vers:semver/>=11.4.0|<11.5.0", "low", "2029-05-29"],
    ["container.mariadb.eol-11.8", "vers:semver/>=11.8.0|<11.9.0", "low", "2028-06-04"],
    ["container.mariadb.eol-12.3", "vers:semver/>=12.3.0|<12.4.0", "low", "2029-06-12"],
    ["container.postgres.eol-15", "vers:semver/>=15.0.0|<16.0.0", "low", "2027-11-11"],
    ["container.postgres.eol-16", "vers:semver/>=16.0.0|<17.0.0", "low", "2028-11-09"],
    ["container.postgres.eol-17", "vers:semver/>=17.0.0|<18.0.0", "low", "2029-11-08"],
    ["container.postgres.eol-18", "vers:semver/>=18.0.0|<19.0.0", "low", "2030-11-14"],
    ["container.postgres.eol-19", "vers:semver/>=19.0.0|<20.0.0", "low", "2031-11-19"],
    ["container.redis.eol-7.2", "vers:semver/>=7.2.0|<7.3.0", "low", "2029-12-01"],
    ["container.redis.eol-7.4", "vers:semver/>=7.4.0|<7.5.0", "low", "2029-12-01"],
    ["container.redis.eol-8.2", "vers:semver/>=8.2.0|<8.3.0", "low", "2030-09-01"],
    ["container.redis.eol-8.8", "vers:semver/>=8.8.0|<8.9.0", "low", "2027-01-29"],
    ["container.host-sles.eol-15.7", "vers:semver/>=15.7.0|<15.8.0", "low", "2031-07-31"],
    ["container.host-sles.eol-16.0", "vers:semver/>=16.0.0|<16.1.0", "low", "2027-11-30"],
    ["container.host-sles.eol-16.1", "vers:semver/>=16.1.0|<16.2.0", "low", "2028-11-30"],
    ["container.debian.eol-13", "vers:semver/>=13.0.0|<14.0.0", "low", "2030-06-30"],
    ["container.host-ubuntu.eol-22.04", "vers:semver/>=22.4.0|<22.5.0", "low", "2027-05-31"],
    ["container.host-ubuntu.eol-24.04", "vers:semver/>=24.4.0|<24.5.0", "low", "2029-05-31"],
    ["container.host-ubuntu.eol-26.04", "vers:semver/>=26.4.0|<26.5.0", "low", "2031-05-31"],
    ["container.host-ubuntu.eol-26.10", "vers:semver/>=26.10.0|<26.11.0", "low", "2027-07-31"],
    ["container.jvm.amazoncorretto.11", "vers:semver/11-al2023|11-alpine|11-jdk|11", "low", "2032-01-31"],
    ["container.jvm.amazoncorretto.17", "vers:semver/17-al2023|17-alpine|17-jdk|17", "low", "2029-10-31"],
    ["container.jvm.amazoncorretto.21", "vers:semver/21-al2023|21-alpine|21-jdk|21", "low", "2030-10-31"],
    ["container.jvm.amazoncorretto.25", "vers:semver/25-al2023|25-alpine|25-jdk|25", "low", "2032-10-31"],
    ["container.jvm.amazoncorretto.27", "vers:semver/27-al2023|27-alpine|27-jdk|27", "low", "2027-04-30"],
    ["container.jvm.azul-zulu.11", "vers:semver/11-jdk-almalinux|11-jdk-alpine", "low", "2032-01-31"],
    ["container.jvm.azul-zulu.17", "vers:semver/17-jdk-almalinux|17-jdk-alpine", "low", "2029-09-30"],
    ["container.jvm.azul-zulu.21", "vers:semver/21-jdk-almalinux|21-jdk-alpine", "low", "2031-09-30"],
    ["container.jvm.azul-zulu.25", "vers:semver/25-jdk-almalinux|25-jdk-alpine", "low", "2033-09-30"],
    ["container.jvm.azul-zulu.27", "vers:semver/27-jdk-almalinux|27-jdk-alpine", "low", "2027-03-31"],
    ["container.jvm.azul-zulu.8", "vers:semver/8-jdk-almalinux|8-jdk-alpine", "low", "2030-12-31"],
    ["container.jvm.eclipse-temurin.27", "vers:semver/27-jdk|27-jdk-alpine|27", "low", "2027-03-31"],
    ["container.host-almalinux.end-of-life-10", "vers:semver/>=10.0.0|<11.0.0", "low", "2035-05-31"],
    ["container.host-almalinux.end-of-life-8", "vers:semver/>=8.0.0|<9.0.0", "low", "2029-05-31"],
    ["container.host-almalinux.end-of-life-9", "vers:semver/>=9.0.0|<10.0.0", "low", "2032-05-31"],
    ["container.host-fedora.end-of-life-44", "vers:semver/>=44.0.0|<45.0.0", "low", "2027-06-02"],
    ["container.host-fedora.end-of-life-45", "vers:semver/>=45.0.0|<46.0.0", "low", "2027-12-08"],
    ["container.host-freebsd.end-of-life-14.4", "vers:semver/14.4.0-RELEASE|14.4.0", "low", "2026-12-31"],
    ["container.host-freebsd.end-of-life-14.5", "vers:semver/14.5.0-RELEASE|14.5.0", "low", "2027-06-30"],
    ["container.host-freebsd.end-of-life-15.1", "vers:semver/15.1.0-RELEASE|15.1.0", "low", "2027-03-31"],
    ["container.host-freebsd.end-of-life-15.2", "vers:semver/15.2.0-RELEASE|15.2.0", "low", "2027-09-30"],
    ["container.host-rocky-linux.end-of-life-10", "vers:semver/>=10.0.0|<11.0.0", "low", "2035-05-31"],
    ["container.host-rocky-linux.end-of-life-8", "vers:semver/>=8.0.0|<9.0.0", "low", "2029-05-31"],
    ["container.host-rocky-linux.end-of-life-9", "vers:semver/>=9.0.0|<10.0.0", "low", "2032-05-31"],
    [
      "container.host-windows-11-enterprise-education.end-of-life-24h2",
      "vers:intdot/>=10.0.26100|<10.0.26101",
      "low",
      "2027-10-12",
    ],
    [
      "container.host-windows-11-enterprise-education.end-of-life-25h2",
      "vers:intdot/>=10.0.26200|<10.0.26201",
      "low",
      "2028-10-10",
    ],
    [
      "container.host-windows-11-enterprise-education.end-of-life-26h1",
      "vers:intdot/>=10.0.28000|<10.0.28001",
      "low",
      "2029-03-13",
    ],
    [
      "container.host-windows-11-enterprise-education.end-of-life-26h2",
      "vers:intdot/>=10.0.26300|<10.0.26301",
      "low",
      "2029-10-09",
    ],
    [
      "container.host-windows-11-home-pro.end-of-life-25h2",
      "vers:intdot/>=10.0.26200|<10.0.26201",
      "low",
      "2027-10-12",
    ],
    [
      "container.host-windows-11-home-pro.end-of-life-26h1",
      "vers:intdot/>=10.0.28000|<10.0.28001",
      "low",
      "2028-03-14",
    ],
  ];
  const known = new Set(pinned.map(([id]) => id));
  assert.deepEqual(
    scheduled
      .filter((rule) => !rule.id.startsWith("container.server."))
      // New lines from the distro importers are allowed; every other rule is listed above.
      .filter((rule) => known.has(rule.id) || !/^container\.host-(?:alpine|ubuntu)\./u.test(rule.id))
      .map((rule) => [rule.id, rule.vers, rule.severity, rule.deadline]),
    pinned,
  );
  assert.deepEqual(
    scheduled
      .filter((rule) => rule.id.startsWith("container.server."))
      .map((rule) => [rule.id, rule.severity, rule.deadline]),
    [
      ["container.server.tomcat.9.0", "low", "2027-03-31"],
      ["container.server.rabbitmq.4.4", "low", "2027-07-31"],
      ["container.server.rabbitmq.4.3", "low", "2027-01-31"],
      ["container.server.elasticsearch.8", "low", "2027-07-15"],
    ],
  );
  for (const [rule, version, affected] of [
    ["container.node.eol-22-and-older", "22.4.0", true],
    ["container.node.eol-22-and-older", "21.9.0", false],
    ["container.node.eol-22-and-older", "24.0.0", false],
    ["container.postgres.eol-14-and-older", "14.5.0", true],
    ["container.postgres.eol-14-and-older", "15.0.0", false],
    ["container.postgres.eol-14-and-older", "13.9.0", false],
    ["container.redis.eol-6.2-and-older", "6.2.0", true],
    ["container.redis.eol-6.2-and-older", "6.2.7", true],
    ["container.redis.eol-6.2-and-older", "6.3.0", false],
    ["container.redis.eol-6.2-and-older", "6.1.9", false],
    ["container.ruby.eol-3.3-and-older", "3.3.6", true],
    ["container.ruby.eol-3.3-and-older", "3.2.8", false],
    ["container.ruby.eol-3.3-and-older", "3.4.1", false],
  ] as const) {
    assert.equal(
      versContains(allRules.find((item) => item.id === rule)!.vers, version),
      affected,
      `${rule} ${version}`,
    );
  }
});
