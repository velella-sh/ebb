import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";

import type { RegistryV2 } from "../../src/registry.js";
import { diffDrafts, loadAcknowledged } from "../../tools/importers/diff.js";
import { MAVEN_CENTRAL, mavenRelocationImporter, metadataUrl, pomUrl } from "../../tools/importers/java-2.js";
import { MAVEN_CANDIDATES, readMavenSelection } from "../../tools/importers/maven-candidates.js";
import { rankedMavenImporter } from "../../tools/importers/maven-ranked.js";
import { scanCheckpoint } from "../../tools/importers/scan-checkpoint.js";
import { execute, runImporter } from "../../tools/importers/run.js";
import { ImporterError } from "../../tools/importers/types.js";
import type { ImporterContext } from "../../tools/importers/types.js";

const recording = resolve("tests/importers/recordings/java-2.json");

test("drafts relocation rules from the real recording", async () => {
  const drafts = await execute(mavenRelocationImporter, { replay: recording });
  assert.deepEqual(
    drafts.rules.map((rule) => [rule.id, rule.vers, rule.replacement]),
    [
      ["java.maven.mysql.mysql-connector-java.relocated", "vers:maven/>=8.0.31", "com.mysql:mysql-connector-j"],
      [
        "java.maven.org.hibernate.hibernate-entitymanager.relocated",
        "vers:maven/>=6.0.0.Alpha3",
        "org.hibernate.orm:hibernate-entitymanager",
      ],
      ["java.maven.org.slf4j.slf4j-log4j12.relocated", "vers:maven/>=2.0.13", "org.slf4j:slf4j-reload4j"],
    ],
  );
  assert.deepEqual(
    drafts.rules.map((rule) => rule.replacements),
    [
      [{ purl: "pkg:maven/com.mysql/mysql-connector-j", name: "com.mysql:mysql-connector-j", kind: "successor" }],
      [
        {
          purl: "pkg:maven/org.hibernate.orm/hibernate-entitymanager",
          name: "org.hibernate.orm:hibernate-entitymanager",
          kind: "successor",
        },
      ],
      [{ purl: "pkg:maven/org.slf4j/slf4j-reload4j", name: "org.slf4j:slf4j-reload4j", kind: "successor" }],
    ],
  );
  assert.ok(
    drafts.rules.every((rule) => rule.provenance.importer === "java-2" && rule.provenance.observedAt === "2026-10-17"),
  );
  assert.deepEqual(drafts.notes, [
    "xml-apis:xml-apis was skipped: its relocation keeps the same coordinates and only changes the version.",
  ]);
  assert.match(drafts.rules[0]!.summary, /Its message says: "MySQL Connector\/J artifacts moved/);
});

test("reviewed rules match their drafts", async () => {
  const registry = JSON.parse(await readFile(resolve("registry/java.json"), "utf8")) as RegistryV2;
  const drafts = await execute(mavenRelocationImporter, { replay: recording });
  drafts.observedPurls = MAVEN_CANDIDATES.map((candidate) => `pkg:maven/${candidate.replace(":", "/")}`);
  const diff = diffDrafts(drafts, registry, await loadAcknowledged());
  assert.deepEqual(diff.acknowledged, [
    "java.maven.mysql.mysql-connector-java.relocated",
    "java.maven.org.hibernate.hibernate-entitymanager.relocated",
  ]);
  assert.deepEqual(diff.changed, []);
  assert.deepEqual(diff.removed, []);
  assert.equal(diff.added.length, 0);
});

test("the candidate list is sorted and holds Maven coordinates", () => {
  assert.deepEqual([...MAVEN_CANDIDATES], [...MAVEN_CANDIDATES].sort());
  for (const candidate of MAVEN_CANDIDATES) assert.match(candidate, /^[a-z0-9._-]+:[a-z0-9._-]+$/);
});

const pom = (relocation: string) => `<project><distributionManagement>${relocation}</distributionManagement></project>`;
const metadata = (versions: string[], release = versions.at(-1)!) =>
  `<metadata><versioning><release>${release}</release><versions>${versions.map((version) => `<version>${version}</version>`).join("")}</versions></versioning></metadata>`;

function context(files: Record<string, string | Error>): ImporterContext {
  return {
    now: new Date("2026-10-17T12:00:00Z"),
    async fetchText(url) {
      const value = files[url];
      if (value instanceof Error) throw value;
      if (value === undefined) throw new ImporterError(`GET ${url} failed: HTTP 404`);
      return value;
    },
  };
}

test("walks down from the newest version and stops where the relocation ends", async () => {
  const relocation = "<relocation><groupId>new.group</groupId><artifactId>new-art</artifactId></relocation>";
  const files: Record<string, string> = {};
  for (const candidate of MAVEN_CANDIDATES) {
    const [group, artifact] = candidate.split(":") as [string, string];
    files[metadataUrl(group, artifact)] = metadata(["1.0", "2.0", "3.0"]);
    files[pomUrl(group, artifact, "3.0")] = pom(relocation);
    files[pomUrl(group, artifact, "2.0")] = pom(relocation);
    files[pomUrl(group, artifact, "1.0")] = pom("");
  }
  const result = await runImporter(mavenRelocationImporter, context(files));
  assert.equal(result.rules.length, MAVEN_CANDIDATES.length);
  assert.ok(result.rules.every((rule) => rule.vers === "vers:maven/>=2.0" && rule.replacement === "new.group:new-art"));
  assert.ok(
    result.rules.every((rule) =>
      rule.sources[0]!.url.endsWith("/3.0/" + rule.sources[0]!.url.split("/").at(-3) + "-3.0.pom"),
    ),
  );
});

test("a candidate with no relocation or no metadata is a note, not a rule", async () => {
  const files: Record<string, string> = {};
  const [first, ...rest] = MAVEN_CANDIDATES;
  const [group, artifact] = first!.split(":") as [string, string];
  files[metadataUrl(group, artifact)] = metadata(["1.0"]);
  files[pomUrl(group, artifact, "1.0")] = pom("");
  const result = await runImporter(mavenRelocationImporter, context(files));
  assert.deepEqual(result.rules, []);
  assert.equal(result.notes[0], `${first} 1.0 does not declare a relocation.`);
  assert.deepEqual(
    result.notes.slice(1),
    rest.map((candidate) => `${candidate} was not found on Maven Central.`),
  );
});

test("a failure other than a missing file stops the run", async () => {
  const failing = context({});
  const broken: ImporterContext = {
    ...failing,
    async fetchText(url) {
      throw new ImporterError(`GET ${url} failed: HTTP 503`);
    },
  };
  await assert.rejects(runImporter(mavenRelocationImporter, broken), /HTTP 503/);
  assert.ok(MAVEN_CENTRAL.startsWith("https://"));
});

test("pins the ranked Maven cohort and resumes verification at the request cap", async () => {
  const snapshot = await readMavenSelection();
  assert.equal(snapshot.rows[0]?.[1], "org.apache.maven.plugins:maven-compiler-plugin");
  assert.equal(snapshot.rows.length + snapshot.additional.rows.length, 102);

  const inventory = (group: string, versions: string[]) =>
    metadata(versions).replace("<metadata>", `<metadata><groupId>${group}</groupId><artifactId>artifact</artifactId>`);
  const old = "old.group";
  const moved = "<relocation><groupId>new.group</groupId></relocation>";
  const files = {
    [metadataUrl(old, "artifact")]: inventory(old, ["1", "2"]),
    [pomUrl(old, "artifact", "2")]: pom(moved),
    [pomUrl(old, "artifact", "1")]: pom(""),
    [metadataUrl("new.group", "artifact")]: inventory("new.group", ["2"]),
    [pomUrl("new.group", "artifact", "2")]: pom(""),
  };
  const directory = await mkdtemp(join(tmpdir(), "ebb-ranked-maven-"));
  try {
    const importer = rankedMavenImporter([`${old}:artifact`]);
    const paused = await scanCheckpoint(context(files), directory, snapshot.sha256, 2);
    await assert.rejects(runImporter(importer, paused), /request cap/);
    const resumed = await scanCheckpoint(context(files), directory, snapshot.sha256, 4);
    const result = await runImporter(importer, resumed);
    assert.deepEqual(result, await runImporter(importer, context(files)));
    assert.equal(result.rules[0]?.replacement, "new.group:artifact");
    assert.equal(result.rules[0]?.vers, "vers:maven/2");
    const relocatedAgain = {
      ...files,
      [pomUrl("new.group", "artifact", "2")]: pom(moved.replace("new.group", "another.group")),
    };
    assert.deepEqual((await runImporter(importer, context(relocatedAgain))).rules, []);
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});

test("ranked Maven records only observed POMs and ignores version-only relocations", async () => {
  const group = "org.example";
  const importer = rankedMavenImporter(["bad", "missing:artifact", group + ":artifact"]);
  const inventory = metadata(["1"]).replace(
    "<metadata>",
    `<metadata><groupId>${group}</groupId><artifactId>artifact</artifactId>`,
  );
  const files = { [metadataUrl(group, "artifact")]: inventory };
  const missing = await importer.import(context(files));
  assert.deepEqual(missing.observedPurls, []);
  assert.match(missing.notes.join("\n"), /coordinates are invalid/);
  assert.match(missing.notes.join("\n"), /not found on Maven Central/);
  for (const relocation of ["", "<relocation><groupId>org.example</groupId><version>2</version></relocation>"]) {
    const draft = await importer.import(context({ ...files, [pomUrl(group, "artifact", "1")]: pom(relocation) }));
    assert.deepEqual(draft.rules, []);
    assert.deepEqual(draft.observedPurls, ["pkg:maven/org.example/artifact"]);
    assert.match(draft.notes.join("\n"), relocation ? /same coordinates/ : /does not declare/);
  }
});
