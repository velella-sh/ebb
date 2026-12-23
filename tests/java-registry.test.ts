import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";

import { jdkRuleVersion } from "../src/rule-versions.js";
import { validateRegistryV2 } from "../src/registry.js";
import { versContains } from "../src/vers/index.js";

async function allRules() {
  return validateRegistryV2(JSON.parse(await readFile("registry/java.json", "utf8"))).rules;
}

/** The JDK end-of-support rules; the Maven relocation rules are checked separately. */
async function rules() {
  return (await allRules()).filter((rule) => rule.id.startsWith("java.jdk."));
}

const ORACLE = "https://www.oracle.com/java/technologies/java-se-support-roadmap.html";
const TEMURIN = "https://adoptium.net/support/";

test("java registry has five valid end-of-support rules that cite the Oracle roadmap", async () => {
  const all = (await rules()).filter((rule) => rule.event === "end-of-support");
  assert.equal(all.length, 5);
  for (const rule of all) {
    assert.equal(rule.purl, "pkg:generic/java");
    assert.equal(rule.event, "end-of-support");
    assert.ok(
      rule.sources.some((source) => source.url === ORACLE),
      `${rule.id} does not cite the Oracle roadmap`,
    );
    assert.ok(
      rule.sources.every(({ url }) => url === ORACLE || /^https:\/\/openjdk\.org\/projects\/jdk\/\d+\/$/u.test(url)),
      `${rule.id} cites another source`,
    );
    assert.match(rule.deadline ?? "", /^\d{4}-\d{2}-\d{2}$/u, rule.id);
  }
  const scheduled = (await rules()).filter((rule) => rule.event === "scheduled-end-of-life");
  assert.ok(scheduled.length >= 1);
  for (const rule of scheduled) {
    assert.ok(
      rule.sources.every((source) => source.url === TEMURIN),
      rule.id,
    );
  }
});

test("rules that mention Temurin cite its support page", async () => {
  for (const rule of await rules()) {
    assert.equal(
      /Temurin/.test(rule.summary),
      rule.sources.some((source) => source.url === TEMURIN),
      rule.id,
    );
  }
});

test("only non-LTS feature releases fall inside a range; LTS releases never do", async () => {
  const ranges = (await rules()).map((rule) => rule.vers);
  const affected = (major: number) => ranges.some((range) => versContains(range, jdkRuleVersion(major)));
  for (const major of [9, 10, 12, 13, 14, 15, 16, 18, 19, 20, 22, 23, 24, 26])
    assert.equal(affected(major), true, `Java ${major}`);
  for (const major of [8, 11, 17, 21, 25, 28, 29]) assert.equal(affected(major), false, `Java ${major}`);
  assert.equal(affected(27), true, `Java 27`);
});

test("relocation rules name Maven coordinates and cite the artifact's own POM", async () => {
  const relocations = (await allRules()).filter((rule) => rule.event === "deprecated");
  assert.deepEqual(
    relocations.map((rule) => rule.purl),
    [
      "pkg:maven/mysql/mysql-connector-java",
      "pkg:maven/org.slf4j/slf4j-log4j12",
      "pkg:maven/org.hibernate/hibernate-entitymanager",
      "pkg:maven/org.hibernate/hibernate-core",
      "pkg:maven/org.hibernate/hibernate-validator",
      "pkg:maven/org.hibernate/hibernate-jpamodelgen",
      "pkg:maven/org.hibernate.orm/hibernate-jpamodelgen",
      "pkg:maven/org.hibernate/hibernate-infinispan",
      "pkg:maven/org.apache.activemq/artemis-server",
      "pkg:maven/org.apache.commons/commons-io",
    ],
  );
  for (const rule of relocations) {
    assert.equal(rule.event, "deprecated");
    assert.ok(rule.replacement, rule.id);
    assert.match(rule.sources[0]!.url, /^https:\/\/repo1\.maven\.org\/maven2\/.+\.pom$/, rule.id);
    // A relocation read from one release claims that release alone.
    assert.match(rule.vers, /^vers:maven\/(>=|\d)/, rule.id);
  }
  const mysql = relocations[0]!;
  assert.equal(versContains(mysql.vers, "8.0.33"), true);
  assert.equal(versContains(mysql.vers, "8.0.28"), false);
});

const SPRING_BOOT_PURL = "pkg:maven/org.springframework.boot/spring-boot";

test("Spring Boot registry covers retired 1.x, 2.x, and 3.x lines with migration guidance", async () => {
  const boot = (await allRules()).filter((rule) => rule.id.startsWith("java.maven.spring-boot.legacy-"));
  assert.equal(boot.length, 3);
  assert.deepEqual(
    boot.map((rule) => rule.vers),
    ["vers:maven/>=1.0.0|<2.0.0", "vers:maven/>=2.0.0|<3.0.0", "vers:maven/>=3.0.0|<4.0.0"],
  );
  for (const rule of boot) {
    assert.equal(rule.purl, SPRING_BOOT_PURL);
    assert.equal(rule.event, "end-of-support");
    assert.equal(rule.replacement, "Spring Boot 4.1.x");
    assert.ok(rule.sources.some((source) => source.url.startsWith("https://spring.io/")));
    assert.ok(
      rule.migration?.steps.some((step) => step.targets === "declaration"),
      rule.id,
    );
    assert.ok(rule.migration?.verification.length, rule.id);
  }
});

test("Spring Boot lifecycle ranges flag retired lines but not supported 4.x releases", async () => {
  const boot = (await allRules()).filter((rule) => rule.id.startsWith("java.maven.spring-boot."));
  const affected = (version: string) => boot.some((rule) => versContains(rule.vers, version));
  for (const version of ["1.5.22.RELEASE", "2.7.18", "3.3.13", "3.4.13", "3.5.16"]) {
    assert.equal(affected(version), true, version);
  }
  for (const version of ["4.0.9", "4.1.2", "4.2.0-RC1"]) {
    assert.equal(affected(version), false, version);
  }
});
