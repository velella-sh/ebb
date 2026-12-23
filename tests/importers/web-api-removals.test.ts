import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { rulesFor } from "../../src/index.js";
import {
  BASELINE_PATH,
  candidateKey,
  collect,
  COVERAGE_PATH,
  draftRule,
  RECORDING_PATH,
  SELECTION_PATH,
  selectionDigest,
  webApiClaim,
  type Candidate,
  type WebApiSelection,
} from "../../tools/importers/web-api-removals.js";
import { readRecording } from "../../tools/importers/recording.js";

const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
const selection = await json<WebApiSelection>(SELECTION_PATH);
const recording = await readRecording(RECORDING_PATH);
const bodies = new Map(recording.responses.map(({ url, body }) => [url, body!]));
const captures = new Map([...bodies].map(([url, body]) => [url, { body }]));
const of = (symbol: string, browser = "firefox") => rulesFor(`pkg:generic/web-api/${browser}/window/symbol/${symbol}`);

/** One Firefox candidate with a fixed page. */
const candidate: Candidate = {
  browser: "firefox",
  context: "window",
  symbol: "Thing.gone",
  stage: "removed",
  release: "120",
  source: "firefox-120",
  quote: "`Thing.gone` has been removed.",
};
const page = `Firefox 120 was released on November 21, 2023. ${candidate.quote}`;

describe("web API removals", () => {
  it("freezes the cohort, inputs and denominator", async () => {
    assert.equal(selection.digest, selectionDigest(selection));
    for (const input of selection.inputs) {
      // A compacted body carries the digest of the whole response it was cut from.
      assert.equal(input.sha256, /^# ebb-source sha256=(\w+)/u.exec(bodies.get(input.url)!)![1]);
    }
    for (const { body, sha256 } of recording.responses)
      assert.equal(sha256, createHash("sha256").update(body!).digest("hex"));
    const baseline = await json<{ eligibleKeys: string[] }>(BASELINE_PATH);
    const keys = new Set([...selection.candidates.map(candidateKey), ...selection.unresolved.map(({ key }) => key)]);
    assert.deepEqual([...keys].sort(), baseline.eligibleKeys);
    const { coverage } = await json<{ coverage: { numerator: number; denominator: number; growth: number } }>(
      COVERAGE_PATH,
    );
    assert.equal(coverage.denominator, baseline.eligibleKeys.length);
    assert.equal(coverage.numerator, new Set(selection.candidates.map(candidateKey)).size);
    assert.ok(coverage.growth > 0);
  });

  it("replays the same claims twice and proves every registered rule", () => {
    const first = collect(selection, bodies);
    assert.deepEqual(collect(selection, bodies), first);
    for (const { claim } of first) {
      const rule = rulesFor(claim.purl).find(({ id }) => id === claim.id)!;
      assert.equal(rule.vers, claim.vers);
      assert.ok(webApiClaim(rule, captures), rule.id);
      assert.equal(webApiClaim({ ...rule, vers: "vers:intdot/>=1" }, captures), undefined);
    }
  });

  it("lets one engine remove a symbol while others stay unknown", () => {
    assert.deepEqual(
      of("MutationEvent").map(({ event, vers }) => [event, vers]),
      [["removed", "vers:intdot/>=140"]],
    );
    assert.deepEqual(of("MutationEvent", "chrome"), []);
    assert.deepEqual(of("MutationEvent", "safari"), []);
    assert.deepEqual(rulesFor("pkg:generic/web-api/firefox/worker/symbol/IDBDatabase.createMutableFile"), []);
  });

  it("keeps a delayed removal's announcement apart from its first removed release", () => {
    assert.deepEqual(
      of("IDBDatabase.createMutableFile").map(({ event, vers }) => [event, vers]),
      [
        ["deprecated", "vers:intdot/>=102"],
        ["removed", "vers:intdot/>=112"],
      ],
    );
    assert.deepEqual(
      of("NavigateEvent.transitionWhile", "chrome").map(({ event }) => event),
      ["deprecated"],
    );
  });

  it("closes the interval on a restored API and keeps the historical answer", () => {
    assert.equal(draftRule({ ...candidate, restored: "123" }, page).vers, "vers:intdot/>=120|<123");
  });

  it("never turns a trial or a flag into a removal", () => {
    for (const quote of [
      "`Thing.gone` is disabled by default.",
      "`Thing.gone` was removed; an origin trial restores it.",
      "`Thing.gone` is removed behind a preference.",
    ]) {
      const body = `${page} ${quote}`;
      assert.throws(() => draftRule({ ...candidate, quote }, body), /trial or flag/u);
      assert.equal(draftRule({ ...candidate, quote, stage: "disabled-by-default" }, body).event, "deprecated");
    }
  });

  it("refuses a lost statement or an unidentified release", () => {
    assert.throws(() => draftRule(candidate, "Firefox 120 was released on November 21, 2023."), /Missing vendor/u);
    assert.throws(() => draftRule(candidate, candidate.quote), /does not identify/u);
  });
});
