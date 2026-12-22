import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { check, replacementFor, replacementsFor } from "../../src/index.js";
import { purlIdentity } from "../../src/purl.js";
import type { RegistryV2 } from "../../src/registry.js";
import {
  applyRules,
  BASELINE_PATH,
  collect,
  comparePvp,
  COVERAGE_PATH,
  DEPRECATED_URL,
  observationAsOf,
  OBSERVATIONS_PATH,
  parseDeprecations,
  preferredUrl,
  reconcile,
  RECORDING_PATH,
  REGISTRY_PATH,
  SELECTION_PATH,
  selectionDigest,
  type HackageSelection,
  type Observations,
} from "../../tools/importers/hackage-deprecations.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { ImporterError, type ImporterContext } from "../../tools/importers/types.js";

const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
const selection = await json<HackageSelection>(SELECTION_PATH);
const recording = await readRecording(RECORDING_PATH);
const registry = await json<RegistryV2>(REGISTRY_PATH);
const archiveUrl = "https://web.archive.org/web/20261222214643id_/" + DEPRECATED_URL;

/** Hackage as fixed inputs: a deprecation list and the preferred versions of the packages it publishes. */
function hackage(deprecated: [string, string[]][], packages: string[]): ImporterContext {
  const list = deprecated.map(([name, successors]) => ({ "deprecated-package": name, "in-favour-of": successors }));
  const bodies = new Map([
    [DEPRECATED_URL, JSON.stringify(list)],
    [archiveUrl, JSON.stringify(list)],
    ...packages.map((name): [string, string] => [
      preferredUrl(name),
      JSON.stringify({ "normal-version": ["1.0.0"], "deprecated-version": ["0.9"] }),
    ]),
  ]);
  return {
    now: new Date("2026-12-29T12:00:00Z"),
    async fetchText(url) {
      const body = bodies.get(url);
      if (body === undefined) throw new ImporterError(`GET ${url} failed: HTTP 404`);
      return body;
    },
  };
}
const cohort = (packages: string[]): HackageSelection => ({ ...selection, archiveUrl, packages });

describe("Hackage deprecations", () => {
  it("freezes the cohort, inputs and denominator", async () => {
    assert.equal(selection.digest, selectionDigest(selection));
    assert.equal(selection.inputs.length, recording.responses.length);
    for (const input of selection.inputs) {
      const body = recording.responses.find(({ url }) => url === input.url)!.body ?? "";
      assert.equal(createHash("sha256").update(body).digest("hex"), input.sha256);
    }
    const baseline = await json<{ eligibleKeys: string[] }>(BASELINE_PATH);
    const { rules, unresolved } = await collect(replayContext(recording), selection);
    assert.deepEqual(baseline.eligibleKeys, rules.map(({ purl }) => purl).sort());
    const coverage = await json<{ coverage: { numerator: number; denominator: number; growth: number } }>(
      COVERAGE_PATH,
    );
    assert.equal(coverage.coverage.denominator, baseline.eligibleKeys.length);
    assert.equal(coverage.coverage.numerator, rules.length);
    assert.ok(coverage.coverage.growth > 0);
    assert.deepEqual(unresolved, []);
  });

  it("replays to the checked-in rules twice", async () => {
    const first = await collect(replayContext(recording), selection);
    assert.deepEqual(await collect(replayContext(recording), selection), first);
    assert.deepEqual(applyRules(registry, first).changed, []);
    const history = await json<Observations>(OBSERVATIONS_PATH);
    assert.deepEqual(reconcile(history, first.observations), history);
  });

  it("orders Haskell versions as number lists", () => {
    const ordered = ["0.9", "1", "1.0", "1.0.0", "1.2", "1.10"];
    assert.deepEqual([...ordered].reverse().sort(comparePvp), ordered);
    assert.equal(comparePvp("2.1", "2.1"), 0);
    for (const invalid of ["", "1.", "1.0-rc1", "v1"]) assert.throws(() => comparePvp(invalid, "1"), ImporterError);
  });

  it("keeps hyphenated, case-sensitive package identities", () => {
    for (const purl of ["pkg:hackage/network-bytestring", "pkg:hackage/MonadCatchIO-transformers"])
      assert.equal(purlIdentity(purl), purl);
  });

  it("deprecates the package, not a non-preferred version", () => {
    assert.equal(check("pkg:hackage/aeson", "0.7.0.1").matches.length, 0);
    assert.equal(check("pkg:hackage/system-filepath", "0.4.14").matches[0]?.event, "deprecated");
    assert.equal(replacementFor("pkg:hackage/system-filepath", "0.4.14"), "pkg:hackage/filepath");
  });

  it("names no single replacement when the publisher names several or none", () => {
    assert.equal(replacementFor("pkg:hackage/AERN-Basics", "1.0"), null);
    assert.deepEqual(
      replacementsFor("pkg:hackage/AERN-Basics", "1.0").map(({ purl }) => purl),
      ["pkg:hackage/aern2-mp", "pkg:hackage/aern2-real"],
    );
    assert.deepEqual(replacementsFor("pkg:hackage/enumerator", "0.4"), []);
    assert.equal(
      registry.rules.find(({ purl }) => purl === "pkg:hackage/enumerator")?.noSuccessor?.reason,
      "vendor-names-none",
    );
  });

  it("keeps an unresolved successor out of the rule", async () => {
    const context = hackage(
      [
        ["old", ["gone"]],
        ["older", ["old"]],
        ["Same", ["same"]],
      ],
      ["old", "older", "Same", "same"],
    );
    const { rules, unresolved, observations } = await collect(context, cohort(["old", "older", "Same"]));
    assert.ok(rules.every((rule) => !rule.replacement && !rule.replacements && !rule.noSuccessor));
    assert.equal(unresolved.length, 3);
    assert.deepEqual(observations["pkg:hackage/old"]?.successors, ["gone"]);
    await assert.rejects(collect(context, cohort(["same", "Same"])), /Ambiguous/u);
  });

  it("revises a withdrawn replacement and keeps what was said before", async () => {
    const before = await collect(hackage([["old", ["new"]]], ["old", "new"]), cohort(["old"]));
    const after = await collect(hackage([["old", []]], ["old", "new"]), cohort(["old"]));
    const applied = applyRules({ ...registry, rules: [] }, before).registry;
    const revised = applyRules(applied, after);
    assert.deepEqual(revised.changed, ["haskell.hackage.old.deprecated"]);
    assert.equal(revised.registry.rules[0]?.replacement, undefined);
    const history = reconcile(
      { "pkg:hackage/old": [{ ...before.observations["pkg:hackage/old"]!, observedAt: "2026-12-01" }] },
      after.observations,
    );
    assert.deepEqual(observationAsOf(history, "pkg:hackage/old", "2026-12-28")?.successors, ["new"]);
    assert.deepEqual(observationAsOf(history, "pkg:hackage/old", "2026-12-29")?.successors, []);
    assert.equal(observationAsOf(history, "pkg:hackage/old", "2026-11-30"), undefined);
  });

  it("keeps the prior data on a withdrawn notice or a partial response", async () => {
    const before = await collect(hackage([["old", []]], ["old"]), cohort(["old"]));
    const withdrawn = await collect(hackage([["other", []]], ["old"]), cohort(["old"]));
    const applied = applyRules({ ...registry, rules: [] }, before).registry;
    assert.throws(() => applyRules(applied, withdrawn), /withdrew/u);
    for (const body of ["[]", "{}", '[{"deprecated-package":"old"}]', '[{"deprecated-'])
      assert.throws(() => parseDeprecations(body));
  });
});
