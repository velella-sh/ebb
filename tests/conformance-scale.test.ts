import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { readRegistries, syntheticRegistries } from "../bench/fixtures/scale.js";
import { asOf } from "../src/index.js";
import { type RegistryV2Rule } from "../src/registry.js";
import { buildScaleProfile, readScaleDefinition } from "../tools/conformance/conformance-scale.js";

interface Vectors {
  profile: string;
  rules: number;
  asOf: string;
  vectors: Array<{
    id: string;
    query: { purl: string; version: string; asOf: string };
    expected: { status: string; event: string; deadline: string | null; matchedRuleIds: string[] };
  }>;
}

test("the scale profile definition is committed without the large bundle", async () => {
  const definition = readScaleDefinition(".");
  assert.equal(definition.rules, 100_000);
  assert.deepEqual(await readdir("conformance/profiles"), ["scale.json"]);
});

test("the scale profile is deterministic", () => {
  const first = buildScaleProfile(".");
  const second = buildScaleProfile(".");
  assert.deepEqual(first.vectors, second.vectors);
  const projected = syntheticRegistries(readRegistries(), 100_000);
  for (const [ecosystem, registry] of projected) {
    assert.deepEqual(
      first.registries.get(ecosystem)?.rules.map((r) => r.id),
      registry.rules.map((r) => r.id),
    );
  }
  assert.equal(
    [...first.registries.values()].reduce((sum, { rules }) => sum + rules.length, 0),
    100_000,
  );
});

test("the TS reader passes the scale profile from the built asset", async (t) => {
  const temp = await mkdtemp(join(tmpdir(), "ebb-conformance-scale-"));
  t.after(() => rm(temp, { recursive: true, force: true }));
  execFileSync(process.execPath, ["--experimental-strip-types", "tools/conformance/conformance-asset.ts", temp]);
  const archive = (await readdir(temp)).find((name) => name.endsWith(".tar.gz"));
  assert.ok(archive);
  execFileSync("tar", ["-xzf", join(temp, archive), "-C", temp, "conformance/profiles"]);
  const directory = join(temp, "conformance/profiles/scale");
  const vectors = JSON.parse(await readFile(join(directory, "vectors.json"), "utf8")) as Vectors;
  const definition = readScaleDefinition(".");
  assert.equal(vectors.profile, definition.profile);
  assert.equal(vectors.vectors.length, definition.samples);
  const registries = new Map<string, { schemaVersion: string; ecosystem: string; rules: RegistryV2Rule[] }>();
  for (const name of (await readdir(directory)).filter((file) => file !== "vectors.json")) {
    registries.set(name.replace(/\.json$/u, ""), JSON.parse(await readFile(join(directory, name), "utf8")));
  }
  const rules = new Map([...registries.values()].flatMap((registry) => registry.rules.map((rule) => [rule.id, rule])));
  assert.equal(rules.size, vectors.rules);
  // Like the conformance adapters, answer each query from the rules that share its package identity.
  const byPurl = new Map<string, RegistryV2Rule[]>();
  for (const rule of rules.values()) byPurl.set(rule.purl, [...(byPurl.get(rule.purl) ?? []), rule]);
  for (const { id, query, expected } of vectors.vectors) {
    const result = asOf(query.asOf, { rules: byPurl.get(query.purl) ?? [] }).check(query.purl, query.version);
    assert.equal(result.matches.length ? "affected" : "no-match", expected.status, id);
    assert.deepEqual(
      result.matches.map((match) => match.ruleId),
      expected.matchedRuleIds,
      id,
    );
    assert.equal(rules.get(result.matches[0]!.ruleId)?.event, expected.event, id);
    assert.equal(result.matches[0]?.date, expected.deadline, id);
  }
});
