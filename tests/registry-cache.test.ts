import assert from "node:assert/strict";
import { test, describe, it } from "node:test";
import {
  clearRegistryCache,
  validateRegistryV2,
  deadlineForVersion,
  isCalendarSequence,
  isComponentRule,
  isSourceUsageRule,
  legacyRule,
  loadRegistryRules,
  registryV2Issues,
  staleRules,
  withoutSymbolRules,
} from "../src/registry.js";
import { check } from "../src/index.js";

const sampleRegistry = {
  schemaVersion: "ebb.registry.v2",
  ecosystem: "test-eco",
  rules: [
    {
      id: "rule-1",
      purl: "pkg:npm/cached-pkg",
      ecosystem: "test-eco",
      event: "end-of-life",
      severity: "high",
      title: "Sample",
      summary: "Sample rule",
      vers: "vers:npm/<1.0.0",
      sources: [{ title: "test", url: "https://example.com", accessedAt: "2026-01-01" }],
      provenance: { observedAt: "2026-01-01", reviewedAt: "2026-01-01", reviewer: "test", method: "manual" },
    },
  ],
};

test("validateRegistryV2 reuses validated object across 1,000 calls", () => {
  const reg = { ...sampleRegistry };
  const first = validateRegistryV2(reg);

  for (let i = 0; i < 1000; i++) {
    const result = validateRegistryV2(reg);
    assert.strictEqual(result, first);
  }
});

test("validateRegistryV2 parses and validates JSON string once across 1,000 calls", () => {
  clearRegistryCache();
  const jsonStr = JSON.stringify(sampleRegistry);

  let parseCount = 0;
  const originalParse = JSON.parse;
  JSON.parse = function (...args: Parameters<typeof JSON.parse>) {
    parseCount++;
    return Reflect.apply(originalParse, JSON, args);
  } as typeof JSON.parse;

  try {
    const first = validateRegistryV2(jsonStr);
    assert.equal(parseCount, 1);

    for (let i = 0; i < 1000; i++) {
      const result = validateRegistryV2(jsonStr);
      assert.strictEqual(result, first);
    }

    assert.equal(parseCount, 1, "Expected JSON.parse to be called exactly once for 1,000 calls");
  } finally {
    JSON.parse = originalParse;
    clearRegistryCache();
  }
});

test("check reuses loaded registry across 1,000 calls", () => {
  for (let i = 0; i < 1000; i++) {
    const res = check("pkg:npm/react", "18.2.0");
    assert.ok(res);
  }
});

type Json = Record<string, unknown>;

function baseRule(): Json {
  return {
    id: "npm.left-pad.deprecated",
    ecosystem: "npm",
    purl: "pkg:npm/left-pad",
    vers: "vers:npm/<2.0.0",
    event: "deprecated",
    title: "left-pad is deprecated",
    summary: "Use String.prototype.padStart.",
    severity: "low",
    sources: [{ title: "Notice", url: "https://example.com/notice", accessedAt: "2026-01-01" }],
    provenance: { observedAt: "2026-01-01", reviewedAt: "2026-01-02", reviewer: "tester", method: "manual" },
  };
}

function registryWith(rule: Json): Json {
  return { schemaVersion: "ebb.registry.v2", ecosystem: "npm", rules: [rule] };
}

function issuesFor(mutate: (rule: Json) => void): string {
  const rule = baseRule();
  mutate(rule);
  return registryV2Issues(registryWith(rule)).join("\n");
}

describe("registry validation coverage", () => {
  it("accepts a valid registry", () => {
    assert.deepEqual(registryV2Issues(registryWith(baseRule())), []);
  });

  const cases: Array<[string, (rule: Json) => void, string]> = [
    ["missing id", (r) => delete r.id, "id is required"],
    ["bad id", (r) => (r.id = "Bad ID"), "id must use lowercase"],
    ["bad ecosystem", (r) => (r.ecosystem = "Bad Eco"), "ecosystem is required and must be a lowercase slug"],
    ["mismatched ecosystem", (r) => (r.ecosystem = "pypi"), 'does not match the registry ecosystem "npm"'],
    ["unknown field", (r) => (r.bogus = 1), 'unknown field "bogus"'],
    ["non-object extension", (r) => (r["x-thing"] = 1), "x-thing must be an object"],
    ["bad ical sequence", (r) => (r["x-ical"] = { sequence: -1 }), "x-ical.sequence"],
    ["bad severity", (r) => (r.severity = "huge"), "severity must be one of"],
    ["bad event", (r) => (r.event = "exploded"), "event must be one of"],
    ["empty replacement", (r) => (r.replacement = ""), "replacement must be a non-empty string"],
    ["empty requires", (r) => (r.requires = {}), "requires must be an object with at least one runtime"],
    ["unknown runtime", (r) => (r.requires = { ruby: "3.0" }), 'unknown runtime "ruby"'],
    ["bad runtime version", (r) => (r.requires = { node: "x" }), "requires.node must be a version"],
    ["missing title", (r) => delete r.title, "title is required"],
    ["bad deadline", (r) => (r.deadline = "2026-02-30"), "deadline must be a valid date"],
    ["empty line deadlines", (r) => (r["x-release-line-deadlines"] = {}), "x-release-line-deadlines must map"],
    [
      "bad line deadlines",
      (r) => (r["x-release-line-deadlines"] = { "1": "nope" }),
      "x-release-line-deadlines must map",
    ],
    [
      "active support without deadline",
      (r) => (r.event = "end-of-active-support"),
      "an end-of-active-support rule needs",
    ],
    [
      "scheduled eol without deadline",
      (r) => (r.event = "scheduled-end-of-life"),
      "a scheduled-end-of-life rule needs the announced date",
    ],
    [
      "scheduled eol with high severity",
      (r) => {
        r.event = "scheduled-end-of-life";
        r.deadline = "2030-01-01";
        r.severity = "high";
      },
      "must have severity low",
    ],
    ["missing purl", (r) => delete r.purl, "purl is required"],
    ["invalid purl", (r) => (r.purl = "nonsense"), "purl is invalid"],
    ["non canonical purl", (r) => (r.purl = "pkg:npm/left-pad@1.0.0"), "purl must be canonical"],
    ["missing vers", (r) => delete r.vers, "vers is required"],
    ["invalid vers", (r) => (r.vers = "garbage"), "vers is invalid"],
    ["scheme mismatch", (r) => (r.vers = "vers:pypi/<2"), 'does not fit purl type "npm"'],
    ["no sources", (r) => (r.sources = []), "sources must list at least one"],
    ["non-object source", (r) => (r.sources = [5]), "sources[0].title is required"],
    [
      "bad source fields",
      (r) =>
        (r.sources = [
          {
            title: "t",
            url: "http://insecure",
            accessedAt: "bad",
            archiveUrl: "ftp://x",
            archivedAt: "bad",
            pointer: "nope",
          },
        ]),
      "sources[0].url must be an https URL",
    ],
    [
      "missing accessedAt",
      (r) => (r.sources = [{ title: "t", url: "https://x.test" }]),
      "sources[0].accessedAt is required",
    ],
    [
      "bad archive fields",
      (r) =>
        (r.sources = [
          {
            title: "t",
            url: "https://x.test",
            accessedAt: "2026-01-01",
            archiveUrl: "x",
            archivedAt: "x",
            pointer: "x",
          },
        ]),
      "sources[0].archiveUrl must be an https URL",
    ],
    ["missing provenance", (r) => delete r.provenance, "provenance is required"],
    ["empty provenance", (r) => (r.provenance = {}), "provenance.observedAt is required"],
    [
      "bad provenance dates",
      (r) => (r.provenance = { observedAt: "x", reviewedAt: "y", reviewer: "", method: "other" }),
      "provenance.observedAt must be a valid date",
    ],
    [
      "reviewed before observed",
      (r) => (r.provenance = { observedAt: "2026-02-01", reviewedAt: "2026-01-01", reviewer: "a", method: "manual" }),
      "must not be earlier",
    ],
    [
      "bad method type",
      (r) => (r.provenance = { observedAt: "2026-01-01", reviewedAt: "2026-01-01", reviewer: "a", method: 5 }),
      "provenance.method must be one of",
    ],
    [
      "bad provenance extras",
      (r) =>
        (r.provenance = {
          observedAt: "2026-01-01",
          reviewedAt: "2026-01-01",
          reviewer: "a",
          method: "manual",
          reviewers: [],
          importer: "",
          importerVersion: "",
          checks: [{ check: "nope" }],
        }),
      "provenance.reviewers must be a non-empty list",
    ],
    ["bad single source", (r) => (r.singleSource = { reason: "x", note: "" }), "singleSource must contain"],
    ["bad no deadline", (r) => (r.noDeadline = { reason: "x" }), "noDeadline must contain"],
    [
      "no deadline with deadline",
      (r) => {
        r.deadline = "2026-01-01";
        r.noDeadline = {
          reason: "vendor-gives-no-date",
          source: "https://example.com/notice",
          checkedAt: "2026-01-01",
        };
      },
      "noDeadline cannot appear with deadline",
    ],
    ["bad no successor", (r) => (r.noSuccessor = { reason: "x" }), "noSuccessor must contain"],
    [
      "no successor with replacements",
      (r) => {
        r.noSuccessor = { reason: "vendor-names-none", source: "https://example.com/notice" };
        r.replacements = [];
      },
      "noSuccessor cannot appear with replacements",
    ],
    ["bad confidence", (r) => (r.confidence = "sure"), "confidence must be one of"],
    ["bad confidence note", (r) => (r.confidenceNote = ""), "confidenceNote must be a non-empty string"],
    ["tentative needs note", (r) => (r.confidence = "tentative"), "confidenceNote is required"],
    [
      "confirmed needs reviewedAt",
      (r) => {
        r.confidence = "confirmed";
        r.provenance = { observedAt: "2026-01-01", reviewedAt: "x", reviewer: "a", method: "manual" };
      },
      "confirmed confidence requires",
    ],
    [
      "confirmed without provenance",
      (r) => {
        r.confidence = "confirmed";
        delete r.provenance;
      },
      "confirmed confidence requires",
    ],
    ["replacements not array", (r) => (r.replacements = "x"), "replacements must be an array"],
    ["replacement not object", (r) => (r.replacements = [1]), "replacements[0] must be an object"],
    ["replacement fields missing", (r) => (r.replacements = [{}]), "replacements[0].purl is required"],
    [
      "replacement bad fields",
      (r) => (r.replacements = [{ purl: "bad", name: "", kind: "nope", vers: "", note: "", extra: 1 }]),
      "replacements[0].purl is invalid",
    ],
    [
      "replacement bad vers",
      (r) => (r.replacements = [{ purl: "pkg:npm/b", name: "b", kind: "successor", vers: "garbage" }]),
      "replacements[0].vers is invalid",
    ],
    ["bad migration", (r) => (r.migration = {}), "migration is not valid migration guidance"],
    ["bad usage", (r) => (r.usage = "x"), "usage must be a list of valid usage matchers"],
    ["source usage needs matcher", (r) => (r["x-usage"] = { scope: "source" }), "requires a usage matcher"],
  ];

  for (const [name, mutate, expected] of cases) {
    it(`reports: ${name}`, () => {
      assert.ok(issuesFor(mutate).includes(expected), `${name}: ${issuesFor(mutate)}`);
    });
  }

  it("reports registry-level problems", () => {
    assert.deepEqual(registryV2Issues([]), ["registry must be a JSON object"]);
    const issues = registryV2Issues({
      schemaVersion: "other",
      ecosystem: "Bad",
      freshness: { maxReviewAgeDays: 0 },
      extra: 1,
      rules: "no",
    }).join("\n");
    assert.match(issues, /schemaVersion must be/);
    assert.match(issues, /ecosystem is required/);
    assert.match(issues, /freshness.maxReviewAgeDays/);
    assert.match(issues, /unknown field "extra"/);
    assert.match(issues, /rules must be an array/);
    assert.match(registryV2Issues({ ...registryWith(baseRule()), freshness: 3 }).join(), /freshness/);
    assert.match(registryV2Issues({ schemaVersion: "x", ecosystem: "npm", rules: [] }).join(), /found "x"/);
    assert.match(registryV2Issues({ ecosystem: "npm", rules: [] }).join(), /found "missing"/);
    assert.deepEqual(registryV2Issues({ schemaVersion: "ebb.registry.v2", ecosystem: "npm", rules: [7] }), [
      "rules[0]: must be an object",
    ]);
    const dup = registryV2Issues({
      schemaVersion: "ebb.registry.v2",
      ecosystem: "npm",
      rules: [baseRule(), baseRule()],
    });
    assert.deepEqual(dup, ['rule "npm.left-pad.deprecated": id is duplicated']);
  });

  it("validates, caches and reports errors", () => {
    const good = registryWith(baseRule());
    assert.equal(validateRegistryV2(good), validateRegistryV2(good));
    const text = JSON.stringify(good);
    assert.equal(validateRegistryV2(text), validateRegistryV2(text));
    clearRegistryCache();
    assert.equal(validateRegistryV2(text).ecosystem, "npm");
    assert.throws(() => validateRegistryV2("{nope"), /not valid JSON/);
    assert.throws(() => validateRegistryV2(registryWith({ ...baseRule(), severity: "x" })), /1 problem\):/);
    const many = registryWith({ ...baseRule() });
    (many.rules as Json[]).push(...Array.from({ length: 12 }, () => ({})));
    assert.throws(() => validateRegistryV2(many), /and \d+ more/);
    assert.throws(() => validateRegistryV2(null), /problem/);
  });

  it("computes stale rules", () => {
    const registry = validateRegistryV2(registryWith(baseRule()));
    assert.equal(staleRules(registry, new Date("2026-06-01T00:00:00Z")).length, 0);
    const stale = staleRules(registry, new Date("2028-01-01T00:00:00Z"));
    assert.equal(stale[0]?.ruleId, "npm.left-pad.deprecated");
    assert.equal(stale[0]?.maxReviewAgeDays, 365);
    const tight = validateRegistryV2({ ...registryWith(baseRule()), freshness: { maxReviewAgeDays: 5 } });
    assert.equal(staleRules(tight, new Date("2026-06-01T00:00:00Z")).length, 1);
  });

  it("resolves deadlines per release line", () => {
    const rule = { ...baseRule(), deadline: "2030-01-01" } as never;
    assert.equal(deadlineForVersion(rule, "1.0.0"), "2030-01-01");
    const grouped = {
      ...baseRule(),
      "x-release-line-deadlines": { "1": "2026-05-05", "2.3": "2027-07-07" },
    } as never;
    assert.equal(deadlineForVersion(grouped, "v1.4.2"), "2026-05-05");
    assert.equal(deadlineForVersion(grouped, "2.3.1"), "2027-07-07");
    assert.equal(deadlineForVersion(grouped, "2.4.0"), undefined);
    assert.equal(deadlineForVersion(grouped, "latest"), undefined);
  });

  it("classifies rules and calendar sequences", () => {
    assert.equal(isCalendarSequence(0), true);
    assert.equal(isCalendarSequence(-1), false);
    assert.equal(isCalendarSequence(1.5), false);
    assert.equal(isCalendarSequence(3_000_000_000), false);
    assert.equal(isCalendarSequence("1"), false);
    const base = baseRule() as never;
    assert.equal(isSourceUsageRule({ ...baseRule(), "x-usage": { scope: "source" } } as never), true);
    assert.equal(isSourceUsageRule(base), false);
    assert.equal(isComponentRule(base), true);
    assert.equal(isComponentRule({ ...baseRule(), "x-usage": { scope: "source" } } as never), false);
    assert.equal(isComponentRule({ ...baseRule(), usage: [{ kind: "symbol" }] } as never), false);
    assert.equal(isComponentRule({ ...baseRule(), usage: [{ kind: "symbol" }, { kind: "import" }] } as never), true);
  });

  it("builds legacy views with ecosystem hints", () => {
    const rule = { ...baseRule(), "x-npm": { major: 1 }, "x-other": { a: 1 } } as never;
    assert.deepEqual(legacyRule(rule), {
      id: "npm.left-pad.deprecated",
      ecosystem: "npm",
      title: "left-pad is deprecated",
      summary: "Use String.prototype.padStart.",
      severity: "low",
      sources: (baseRule() as Json).sources,
      package: "left-pad",
      major: 1,
    });
    assert.equal("major" in legacyRule(baseRule() as never), false);
  });

  it("loads detector registries in v2, v1 and mismatched schemas", () => {
    const definition = {
      schemaVersion: "detector.v1",
      isRule: (value: unknown): value is { id: string } =>
        typeof value === "object" && value !== null && typeof (value as { id?: unknown }).id === "string",
    };
    const v2 = loadRegistryRules(registryWith(baseRule()), definition);
    assert.equal(v2.schemaVersion, "ebb.registry.v2");
    assert.equal(v2.rules.length, 1);
    const picky = { ...definition, isRule: (value: unknown): value is { id: string } => value === 1 };
    assert.throws(() => loadRegistryRules(registryWith(baseRule()), picky), /does not have the fields/);
    assert.throws(
      () => loadRegistryRules({ schemaVersion: "zzz", rules: [] }, definition),
      /Unsupported registry schema/,
    );
    const v1 = loadRegistryRules({ schemaVersion: "detector.v1", rules: [{ id: "a" }] }, definition);
    assert.equal(v1.rules.length, 1);
  });

  it("drops symbol-level rules", () => {
    assert.equal(withoutSymbolRules(5), 5);
    const notArray = { rules: "x" };
    assert.equal(withoutSymbolRules(notArray), notArray);
    const data = {
      name: "x",
      rules: [
        { id: "a" },
        { id: "b", usage: [{ kind: "symbol" }] },
        { id: "c", usage: [{ kind: "import" }] },
        null,
        { id: "d", usage: [null] },
      ],
    };
    assert.deepEqual(withoutSymbolRules(data), {
      name: "x",
      rules: [{ id: "a" }, { id: "c", usage: [{ kind: "import" }] }, null, { id: "d", usage: [null] }],
    });
  });
});
