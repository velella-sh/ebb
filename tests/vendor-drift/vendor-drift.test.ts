import assert from "node:assert/strict";
import { readFile, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { test, afterEach, mock, describe } from "node:test";
import { type RegistryV2Rule } from "../../src/registry.js";
import {
  checkSources,
  failingCategories,
  loadRegistries,
  updatedLock,
  type SourceObservation,
} from "../../tools/sources/check-sources.js";
import { readGateEvidence } from "../../tools/rule-checks/machine/recording.js";
import { containsDate, evidenceDates } from "../../tools/sources/source-date.js";
import { compare, type Drift } from "../../tools/vendor-drift/compare.js";
import { contentFingerprint } from "../../tools/vendor-drift/content.js";
import { extract } from "../../tools/vendor-drift/extract.js";
import {
  type Locator,
  type Locators,
  dateLocators,
  datedCoverage,
  validateLocators,
} from "../../tools/vendor-drift/locator.js";
import { documentKey, prBody, freshCapture, updateDraftFiles } from "../../tools/vendor-drift/propose.js";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
    // The older table fixtures omit retired PHP and Temurin branches, month-only Cloud Run decommissions
    // the RDS PostgreSQL minor table ended EF Core lines and Quarkus releases.
    if (
      (url === "https://www.php.net/eol.php" ||
        url === "https://adoptium.net/support/" ||
        url === "https://cloud.google.com/functions/docs/runtime-support" ||
        url === "https://learn.microsoft.com/en-us/ef/core/what-is-new/" ||
        url === "https://quarkus.io/eol/" ||
        url.endsWith("/postgresql-release-calendar.html")) &&
      recorded.has(url)
    )
      return recorded.get(url)!;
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

test("a vendor day refines a month even when it equals the sorting boundary", () => {
  const rule = byId.get(target.ruleId)!;
  const monthly = new Map([[rule.id, { ...rule, deadline: "2027-05-31", endOfLifeMonth: "2027-05" }]]);
  assert.deepEqual(compare(table("May 2027"), [selector], monthly), { drift: [], errors: [] });
  const result = compare(table("May 31, 2027"), [selector], monthly);
  assert.equal(result.drift[0]?.previous, "2027-05");
  assert.equal(result.drift[0]?.observed, "2027-05-31");
  assert.equal(result.drift[0]?.dayPrecision, true);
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

describe("propose scenarios", () => {
  const SOURCE = "https://example.com/lifecycle#section";
  const CLEAN = "https://example.com/lifecycle";
  const TODAY = "2026-12-07";
  const STAMP = "20261207123456";

  afterEach(() => mock.restoreAll());

  const availability = (url: string, timestamp: string) =>
    Response.json({ archived_snapshots: { closest: { available: true, url, timestamp, status: "200" } } });

  function stubFetch(handler: (url: string) => Response | Promise<Response>): string[] {
    const calls: string[] = [];
    mock.method(globalThis, "fetch", async (input: string | URL | Request) => {
      const url = String(input instanceof Request ? input.url : input);
      calls.push(url);
      return handler(url);
    });
    return calls;
  }

  function playback(finalUrl: string, status = 200, body = "x"): Response {
    const response = new Response(body, { status });
    Object.defineProperty(response, "url", { value: finalUrl });
    return response;
  }

  test("prBody renders placeholders and escapes pipes", () => {
    const changes = [
      { target: { ruleId: "a.b" }, previous: null, observed: "2027-01-01", evidence: "x | y", dayPrecision: true },
    ] as Drift[];
    const body = prBody(CLEAN, changes, { url: "https://web.archive.org/x", day: TODAY });
    assert.match(body, /\| a\.b \| — \| — \| 2027-01-01 \| x &#124; y \|/);
  });

  test("freshCapture returns a verified capture when the snapshot is from today", async () => {
    const snapshot = `http://web.archive.org/web/${STAMP}/${CLEAN}`;
    const calls = stubFetch((url) => {
      if (url.startsWith("https://archive.org/wayback/available")) return availability(snapshot, STAMP);
      return playback(`https://web.archive.org/web/${STAMP}id_/${CLEAN}`, 200, "<html>ok</html>");
    });
    const result = await freshCapture(SOURCE, TODAY);
    assert.equal(result?.content, "<html>ok</html>");
    assert.deepEqual(result?.capture, { url: `https://web.archive.org/web/${STAMP}/${CLEAN}`, day: TODAY });
    assert.equal(calls.length, 2);
  });

  test("freshCapture requests a new capture when the snapshot is stale and still rejects it", async () => {
    const stale = "20200101123456";
    const calls = stubFetch((url) => {
      if (url.startsWith("https://archive.org/wayback/available"))
        return availability(`http://web.archive.org/web/${stale}/${CLEAN}`, stale);
      return new Response(null, { status: 302 });
    });
    assert.equal(await freshCapture(SOURCE, TODAY), null);
    assert.ok(calls.some((url) => url.startsWith("https://web.archive.org/save/")));
  });

  test("freshCapture tolerates a failing save request", async () => {
    stubFetch((url) => {
      if (url.startsWith("https://archive.org/wayback/available")) return Response.json({});
      return new Response(null, { status: 500 });
    });
    assert.equal(await freshCapture(SOURCE, TODAY), null);
  });

  for (const [name, snapshot, stamp] of [
    ["a foreign host", `http://example.org/web/${STAMP}/${CLEAN}`, STAMP],
    ["a midnight placeholder timestamp", `http://web.archive.org/web/20261207000000/${CLEAN}`, "20261207000000"],
    ["a different source URL", `http://web.archive.org/web/${STAMP}/https://example.com/other`, STAMP],
    ["a non-timestamp path", "http://web.archive.org/other/path", STAMP],
  ] as const) {
    test(`freshCapture rejects ${name}`, async () => {
      stubFetch(() => availability(snapshot, stamp));
      assert.equal(await freshCapture(SOURCE, TODAY), null);
    });
  }

  for (const [name, status, finalUrl] of [
    ["a failed playback", 404, `https://web.archive.org/web/${STAMP}id_/${CLEAN}`],
    ["a redirected playback", 200, "https://web.archive.org/web/20250101000001id_/other"],
  ] as const) {
    test(`freshCapture rejects ${name}`, async () => {
      stubFetch((url) => {
        if (url.startsWith("https://archive.org/wayback/available"))
          return availability(`http://web.archive.org/web/${STAMP}/${CLEAN}`, STAMP);
        return playback(finalUrl, status);
      });
      assert.equal(await freshCapture(SOURCE, TODAY), null);
    });
  }

  test("updateDraftFiles edits deadlines, evidence and iCal sequence", async () => {
    const dir = await mkdtemp(join(tmpdir(), "ebb-propose-"));
    try {
      await mkdir(join(dir, "registry"));
      const rule = (id: string, extra: object = {}) => ({
        id,
        deadline: "2026-01-01",
        sources: [{ url: CLEAN }],
        ...extra,
      });
      const registry = {
        rules: [
          rule("one", { endOfLifeMonth: "2026-01", deadline: "2026-01-31" }),
          rule("two", { calendarSequence: 2 }),
          { id: "untouched", sources: [] },
        ],
      };
      await writeFile(join(dir, "registry", "eco.json"), JSON.stringify(registry));
      const changes = [
        { target: { ruleId: "one" }, observed: "2027-02-02" },
        { target: { ruleId: "two", releaseLine: "1.x" }, observed: "2027-03-03" },
      ] as Drift[];
      const registries = new Map([
        ["one", "eco"],
        ["two", "eco"],
      ]);
      const capture = { url: "https://web.archive.org/c", day: TODAY };
      const files = await updateDraftFiles(dir, CLEAN, changes, capture, registries);
      assert.deepEqual(files, ["registry/eco.json"]);
      const out = JSON.parse(await readFile(join(dir, "registry", "eco.json"), "utf8"));
      assert.equal(out.rules[0].deadline, "2027-02-02");
      assert.equal(out.rules[0].endOfLifeMonth, undefined);
      assert.equal(out.rules[0].calendarSequence, 1);
      assert.equal(out.rules[1].releaseLineDeadlines["1.x"], "2027-03-03");
      assert.equal(out.rules[1].calendarSequence, 3);
      assert.equal(out.rules[1].sources[0].archivedAt, TODAY);
      assert.equal(out.rules[2].calendarSequence, undefined);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
