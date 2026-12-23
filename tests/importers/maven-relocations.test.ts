import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { replacementsFor } from "../../src/index.js";
import type { RegistryV2 } from "../../src/registry.js";
import { followRelocations } from "../../src/relocation.js";
import {
  applyRules,
  BASELINE_PATH,
  COVERAGE_PATH,
  collect,
  coverageReport,
  RECORDING_PATH,
  REGISTRY_PATH,
  type RelocationSelection,
  readRelocation,
  SELECTION_PATH,
  selectionDigest,
  type Target,
} from "../../tools/importers/maven-relocations.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";

const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
const relocation = (body: string) =>
  `<project><distributionManagement><relocation>${body}</relocation></distributionManagement></project>`;

/** Reads the fixture POMs the way the runtime follows rules: one hop for each published POM. */
function follow(poms: Record<string, string>, start: Target) {
  const coordinates = new Map<string, Target>();
  const purl = ({ group, artifact }: Target) => `pkg:maven/${group}/${artifact}`;
  coordinates.set(purl(start), start);
  return followRelocations({ purl: purl(start), version: start.version }, (from, version) => {
    const source = { ...coordinates.get(from)!, version };
    const pom = poms[`${source.group}:${source.artifact}:${version}`];
    if (pom === undefined) return undefined;
    const read = readRelocation(pom, source);
    if ("problem" in read) return undefined;
    coordinates.set(purl(read.target), read.target);
    const item = { purl: purl(read.target), name: read.target.artifact, kind: "successor" as const };
    return { item, version: read.target.version, pom: `${source.artifact}-${version}.pom` };
  });
}

test("applies Maven defaults and rejects what only a build could resolve", () => {
  const source = { group: "g", artifact: "a", version: "1" };
  assert.deepEqual(readRelocation(relocation("<groupId>h</groupId>"), source), {
    target: { group: "h", artifact: "a", version: "1" },
  });
  assert.deepEqual(readRelocation(relocation("<artifactId>b</artifactId><version>2</version>"), source), {
    target: { group: "g", artifact: "b", version: "2" },
  });
  for (const pom of [
    `<!DOCTYPE x [<!ENTITY y SYSTEM "file:///etc/passwd">]>${relocation("<groupId>h</groupId>")}`,
    relocation("<version>${project.version}</version>"),
    relocation("<groupId>../h</groupId>"),
    "<project/>",
  ])
    assert.ok("problem" in readRelocation(pom, source), pom);
});

test("follows two hops and keeps both source POMs", () => {
  const { item, path } = follow(
    {
      "g:a:1": relocation("<artifactId>b</artifactId>"),
      "g:b:1": relocation("<artifactId>c</artifactId><version>2</version>"),
    },
    { group: "g", artifact: "a", version: "1" },
  );
  assert.equal(item?.purl, "pkg:maven/g/c");
  assert.deepEqual(path, {
    stop: "resolved",
    hops: [
      { from: "pkg:maven/g/a@1", to: "pkg:maven/g/b@1", pom: "a-1.pom" },
      { from: "pkg:maven/g/b@1", to: "pkg:maven/g/c@2", pom: "b-1.pom" },
    ],
  });
});

test("stops a loop, a missing POM and a chain that is too long without inventing a target", () => {
  const loop = follow(
    { "g:a:1": relocation("<artifactId>b</artifactId>"), "g:b:1": relocation("<artifactId>a</artifactId>") },
    { group: "g", artifact: "a", version: "1" },
  );
  assert.equal(loop.path.stop, "cycle");
  assert.equal(loop.path.hops.length, 2);

  const missing = followRelocations({ purl: "pkg:maven/g/a", version: "1" }, () => "missing-pom");
  assert.deepEqual(missing, { item: undefined, path: { hops: [], stop: "missing-pom" } });

  let n = 0;
  const long = followRelocations({ purl: "pkg:maven/g/a", version: "1" }, () => ({
    item: { purl: `pkg:maven/g/a${++n}`, name: "a", kind: "successor" },
    version: "1",
    pom: "a.pom",
  }));
  assert.equal(long.path.stop, "depth-limit");
  assert.equal(long.path.hops.length, 8);
});

test("returns the evidenced hop, keeps the classifier and pins a version the POM pins", () => {
  const [moved] = replacementsFor("pkg:maven/org.apache.activemq/artemis-server?classifier=tests", "2.50.0");
  assert.equal(moved?.purl, "pkg:maven/org.apache.artemis/artemis-server?classifier=tests");
  assert.equal(moved?.relocation?.stop, "resolved");
  assert.ok(moved?.relocation?.hops[0]?.pom.endsWith(".pom"));
  const [pinned] = replacementsFor("pkg:maven/org.hibernate/hibernate-infinispan", "5.6.15.Final");
  assert.equal(pinned?.relocation?.hops[0]?.to, "pkg:maven/org.infinispan/infinispan-hibernate-cache-v53@9.3.0.Final");
  assert.deepEqual(replacementsFor("pkg:maven/org.apache.activemq/artemis-server", "2.44.0"), []);
});

test("replays the frozen cohort without changing data", async () => {
  const selection = await json<RelocationSelection>(SELECTION_PATH);
  assert.equal(selectionDigest(selection), selection.digest);
  const recording = await readRecording(RECORDING_PATH);
  const first = await collect(replayContext(recording), selection);
  const second = await collect(replayContext(recording), selection);
  assert.deepEqual(second, first);
  assert.deepEqual(applyRules(await json<RegistryV2>(REGISTRY_PATH), first, selection.archives).changed, []);
  const report = coverageReport(selection, first, await json(BASELINE_PATH), true);
  const published = await json<typeof report>(COVERAGE_PATH);
  assert.deepEqual(published, JSON.parse(JSON.stringify(report)));
  assert.deepEqual((report as { coverage?: unknown }).coverage, { numerator: 5, denominator: 6, growth: 5 });
});
