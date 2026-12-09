import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import type { RegistryV2Rule } from "../../src/registry.js";
import { checkSources, failingCategories, loadRegistries, updatedLock } from "../../tools/check-sources.js";
import type { SourceObservation } from "../../tools/check-sources.js";
import { readGateEvidence } from "../../tools/rule-checks/machine/recording.js";
import { containsDate, evidenceDates } from "../../tools/source-date.js";
import { compare } from "../../tools/vendor-drift/compare.js";
import { contentFingerprint } from "../../tools/vendor-drift/content.js";
import { extract } from "../../tools/vendor-drift/extract.js";
import {
  type Locator,
  type Locators,
  dateLocators,
  datedCoverage,
  validateLocators,
} from "../../tools/vendor-drift/locator.js";
import { documentKey, prBody } from "../../tools/vendor-drift/propose.js";

const LAMBDA = "https://docs.aws.amazon.com/lambda/latest/dg/lambda-runtimes.html";
const registries = await loadRegistries("registry");
const rules = registries.flatMap(({ registry }) => registry.rules);
const byId = new Map(rules.map((rule) => [rule.id, rule]));
const configuredLocators = JSON.parse(await readFile("tools/vendor-drift/locators.json", "utf8")) as Locators;
const locators = dateLocators(configuredLocators);
const sources = JSON.parse(await readFile("tests/fixtures/vendor-drift/sources.json", "utf8")) as Record<
  string,
  string
>;
const baseline = JSON.parse(await readFile("tools/vendor-drift/coverage.json", "utf8")) as ReturnType<
  typeof datedCoverage
> & { sources: number };
const target = { ruleId: "serverless.aws-lambda.nodejs22.x", line: "nodejs22.x" };
const selector: Locator = {
  kind: "html-table",
  lineHeader: "Identifier",
  dateHeader: "Deprecation date",
  targets: [target],
};
const table = (date: string) =>
  `<table><tr><th>Identifier</th><th colspan="2">Deprecation date</th></tr><tr><td>nodejs22.x</td><td>${date}</td><td>over a year</td></tr></table>`;

function checkCoverage(input: RegistryV2Rule[]): void {
  const coverage = datedCoverage(locators, input);
  assert.ok(coverage.watchedRules.length >= baseline.watchedRules.length, "watched dated rule coverage declined");
  assert.deepEqual(
    coverage.missingTargets.filter((entry) => !baseline.missingTargets.includes(entry)),
    [],
    "a dated rule cites a watched document without a locator",
  );
}

test("dated rule coverage never drops or leaves new citations behind", async () => {
  checkCoverage(rules);
  assert.equal(Object.keys(locators).length, baseline.sources);
  const docs = await readFile("docs/vendor-drift.md", "utf8");
  assert.ok(
    docs.includes(
      `${baseline.watchedRules.length} of ${baseline.datedRules} dated rules across ${baseline.sources} documents`,
    ),
  );
  assert.throws(
    () => checkCoverage([...rules, { ...byId.get(target.ruleId)!, id: "serverless.aws-lambda.test-missing-locator" }]),
    /without a locator/,
  );
});

test("locator validation rejects unknown rules and uncited source URLs", () => {
  validateLocators(configuredLocators, rules);
  assert.throws(
    () => validateLocators({ [LAMBDA]: [{ ...selector, targets: [{ ...target, ruleId: "missing-rule" }] }] }, rules),
    /Unknown rule/,
  );
  assert.throws(() => validateLocators({ "https://example.test/other": [selector] }, rules), /does not cite/);
});

test("split Xcode announcements cover and replay only their assigned release lines", async () => {
  const apple2025 = "https://developer.apple.com/news/?id=9s0rgdy9";
  const apple2026 = "https://developer.apple.com/news/upcoming-requirements/?id=04282026a";
  const rule = byId.get("swift.xcode.app-store-15-through-25")!;
  const rawPrior = locators[apple2025]![0]!;
  const prior = { ...rawPrior, targets: rawPrior.targets.filter(({ ruleId }) => ruleId === rule.id) };
  const newer = locators[apple2026]!.find((entry) => entry.targets.some(({ ruleId }) => ruleId === rule.id))!;
  const notices = { [apple2025]: [prior], [apple2026]: [newer] };
  validateLocators(notices, [rule]);
  assert.deepEqual(datedCoverage(notices, [rule]).watchedRules, [rule.id]);
  assert.deepEqual(datedCoverage({ [apple2026]: [newer] }, [rule]), {
    datedRules: 1,
    watchedRules: [],
    missingTargets: [`${apple2025} ${rule.id}:15`],
  });
  assert.throws(() => validateLocators({ [apple2026]: [prior] }, [rule]), /assigned to another source/);
  const ruleWithoutSource = { ...rule, "x-release-line-sources": { "15": apple2025 } };
  assert.throws(() => validateLocators(notices, [ruleWithoutSource]), /must map every dated release line/);
  for (const [url, entries] of Object.entries(notices)) {
    const fixture = await readFile(`tests/fixtures/vendor-drift/${sources[url]}`, "utf8");
    assert.deepEqual(compare(fixture, entries, byId), { drift: [], errors: [] });
  }
});

test("each recorded official source produces one date per configured locator line", async () => {
  const { captures } = await readGateEvidence(".");
  const recorded = new Map(captures.map(({ url, body }) => [url, body]));
  const snapshot = async (url: string) => {
    // The full publisher response includes retired PHP branches that the older table fixture omits.
    if (url === "https://www.php.net/eol.php" && recorded.has(url)) return recorded.get(url)!;
    const file = sources[url];
    if (file) return readFile(`tests/fixtures/vendor-drift/${file}`, "utf8");
    const body = recorded.get(url);
    assert.ok(body, `missing recorded evidence for ${url}`);
    return body;
  };
  for (const [url, entries] of Object.entries(locators)) {
    const fixture = await snapshot(url);
    const errors = (
      await Promise.all(
        entries.map(async (entry) => {
          const policy =
            entry.kind === "text-near" && entry.policySource ? await snapshot(entry.policySource) : undefined;
          return extract(fixture, entry, policy);
        }),
      )
    )
      .flat()
      .filter((entry) => "error" in entry);
    assert.deepEqual(errors, [], url);
  }
});

test("common vendor date spellings retain precision and reject impossible dates", () => {
  assert.ok(containsDate("Ends Sept 07, 2026", "2026-09-07"));
  for (const [text, expected] of [
    ["April 30th, 2026", "2026-04-30"],
    ["Apr. 30, 2026", "2026-04-30"],
    ["Sept 07, 2026", "2026-09-07"],
    ["30th April, 2026", "2026-04-30"],
    ["30-Apr-2026", "2026-04-30"],
    ["30/4/2026", "2026-04-30"],
    ["2026.04.30", "2026-04-30"],
    ["14th of August 2023", "2023-08-14"],
    ["Dec, 2028", "2028-12"],
    ["2028-12", "2028-12"],
    ["2028", "2028"],
  ])
    assert.deepEqual(
      evidenceDates(text!).map(({ iso }) => iso),
      [expected],
    );
  assert.deepEqual(evidenceDates("2027-02-29"), []);
});

test("date changes produce one draft body, and malformed or ambiguous data becomes review evidence", () => {
  assert.deepEqual(compare(table("May 30, 2027"), [selector], byId), { drift: [], errors: [] });
  const moved = compare(table("June 30, 2027"), [selector], byId);
  assert.deepEqual(moved.errors, []);
  assert.equal(moved.drift[0]?.observed, "2027-06-30");
  const capture = { url: `https://web.archive.org/web/20261205080701/${LAMBDA}`, day: "2026-12-05" };
  const body = prBody(LAMBDA, moved.drift, capture);
  assert.match(body, /2027-05-30.*2027-06-30.*June 30, 2027/);
  assert.ok(body.includes(documentKey(LAMBDA)));
  assert.equal(compare(table("June 2027"), [selector], byId).drift[0]?.dayPrecision, false);
  assert.equal(compare(table("May 30, 2027 or June 15, 2027"), [selector], byId).errors.length, 1);
  assert.equal(
    compare(table("June 15, 2027").replace("Deprecation date", "New header"), [selector], byId).errors.length,
    1,
  );
});

test("fingerprints ignore render timestamps but report changed lifecycle dates without failing source checks", async () => {
  const first = `<span data-rendered-at="yes">2026-12-04T22:42:00Z</span>${table("April 30, 2027")}`;
  const regenerated = first.replace("22:42:00", "23:44:00");
  const changed = regenerated.replace("April 30", "May 30") + " April 30, 2027 moved";
  assert.equal(contentFingerprint(first), contentFingerprint(regenerated));
  assert.notEqual(contentFingerprint(first), contentFingerprint(changed));
  const rule = byId.get(target.ruleId)!;
  const now = new Date("2026-12-05T05:30:00Z");
  const observation: SourceObservation = { status: 200, finalUrl: LAMBDA, title: "Lambda", contentSnippet: changed };
  const lock = {
    schemaVersion: "ebb.source-lock.v1" as const,
    sources: {
      [LAMBDA]: { finalUrl: LAMBDA, title: "Lambda", checkedAt: "2026-12-04", contentHash: contentFingerprint(first) },
    },
  };
  const { report, observations } = await checkSources({
    registries: [
      {
        name: "serverless",
        registry: {
          schemaVersion: "ebb.registry.v2",
          ecosystem: "serverless",
          rules: [{ ...rule, sources: rule.sources.filter(({ url }) => url === LAMBDA) }],
        },
      },
    ],
    lock,
    now,
    observe: async () => observation,
  });
  assert.equal(report["content-changed"]?.[0]?.url, LAMBDA);
  assert.deepEqual(failingCategories(report, ["changed", "date-missing"]), []);
  assert.equal(lock.sources[LAMBDA].contentHash, contentFingerprint(first));
  assert.equal(updatedLock(lock, observations, now).sources[LAMBDA]?.contentHash, contentFingerprint(changed));
});

test("calendar dates need explicit vendor evidence and retain the policy context", async () => {
  const migration = await readFile("tests/fixtures/vendor-drift/kubernetes-migration-guide.html", "utf8");
  const locator: Locator = {
    kind: "text-near",
    pattern: "versions of {line} is no longer served as of (v[0-9.]+)",
    targets: [{ ruleId: "kubernetes.extensions.ingress.v1beta1.removed", line: "Ingress" }],
  };
  assert.match((extract(migration, locator)[0] as { error: string }).error, /found 0/);
  const dart = locators["https://dart.dev/changelog"]?.[0];
  assert.ok(dart);
  const fixture = await readFile("tests/fixtures/vendor-drift/vendor-20.html", "utf8");
  assert.match((extract(fixture, dart)[0] as { error: string }).error, /policy wording is missing/);
  assert.equal(
    (extract(table("1/31/2027"), { ...selector, dateFormat: "month-first" })[0] as { date: { iso: string } }).date.iso,
    "2027-01-31",
  );
});
