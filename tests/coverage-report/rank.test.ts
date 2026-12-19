import assert from "node:assert/strict";
import { test, describe } from "node:test";
import { type RegistryV2 } from "../../src/registry.js";
import { rankGaps, type RankInputs } from "../../tools/coverage/rank.js";
import { type ExpectedRuntime } from "../../tools/coverage/runtimes.js";
import { fingerprint } from "../../tools/importers/diff.js";
import { type DraftRegistry } from "../../tools/importers/types.js";
import { asOf, oldSource, rule } from "./fixture.js";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const registry = (ecosystem: string, rules: RegistryV2["rules"] = []): RegistryV2 => ({
  schemaVersion: "ebb.registry.v2",
  ecosystem,
  rules,
});
const source = { title: "Vendor", url: oldSource, accessedAt: asOf };
const stale = rule("stale", { event: "deprecated", replacement: "legacy" });
const draft = (id: string, purl: string, deadline: string) =>
  rule(id, {
    ecosystem: "go",
    purl,
    vers: "vers:golang/*",
    event: "deprecated",
    deadline,
    sources: [source],
  });
const open = draft("wanted", "pkg:golang/example.com/wanted", "2026-11-29");
const acknowledged = draft("acknowledged", "pkg:golang/example.com/acknowledged", "2026-11-29");
const shipped = draft("shipped", "pkg:golang/example.com/shipped", "2026-11-29");
const recordedDraft = (ecosystem: string, rules: DraftRegistry["rules"]): DraftRegistry => ({
  ecosystem,
  importer: ecosystem,
  observedAt: asOf,
  rules,
  notes: [],
});
const line: ExpectedRuntime["lines"][number] = {
  id: "1",
  lineVers: "vers:semver/>=1.0.0|<2.0.0",
  sampleVersion: "1.1.0",
  status: "ended",
  end: { date: "2026-11-27", precision: "day" },
};
const runtime: ExpectedRuntime = {
  runtime: "nodejs",
  purl: "pkg:generic/nodejs",
  registry: "nodejs.json",
  scheduleUrl: oldSource,
  reviewedAt: asOf,
  sources: [source],
  lines: [line],
};
const inventoryItem = (key: string, boundary?: string) => ({
  key,
  component: "pkg:generic/database",
  reason: "Vendor boundary",
  evidence: oldSource,
  registry: "database.json",
  batch: "gaps-to-rules-4" as const,
  ...(boundary ? { boundary } : {}),
});
const common: RankInputs = {
  asOf,
  registries: [
    { ...registry("nodejs", [stale]), freshness: { maxReviewAgeDays: 10 } },
    registry("go", [shipped]),
    registry("npm"),
  ],
  runtimes: [runtime, { ...runtime, runtime: "linux", purl: "pkg:generic/linux", registry: "infrastructure.json" }],
  sources: new Map(),
  drafts: [
    { file: "go.json", draft: recordedDraft("go", [open, shipped, acknowledged]) },
    { file: "npm.json", draft: recordedDraft("npm", [draft("npm", "pkg:npm/example", "2026-11-29")]) },
  ],
  acknowledged: { "go:acknowledged": fingerprint(acknowledged) },
  issues: [
    { number: 7, state: "OPEN", body: "<!-- ebb-rule-candidate: wanted -->" },
    { number: 5, state: "closed", body: "<!-- ebb-rule-candidate: wanted -->" },
  ],
  baseline: [
    { kind: "stale-rule", key: "stale" },
    { kind: "dead-source", key: "disappeared" },
  ],
  inventory: [inventoryItem("unknown"), inventoryItem("near", "2026-12-01"), inventoryItem("month-only", "2026-12")],
};

test("ranks reproducibly and excludes other tracks, acknowledged drafts and closed requests", () => {
  const result = rankGaps(common);
  assert.equal(result.baseline, 2);
  assert.equal(result.absentFromCheckout, 1);
  assert.deepEqual(
    result.rows.map(({ key, score }) => [key, score]),
    [
      ["go:wanted", 376],
      ["linux/1/missing-rule", 367],
      ["stale", 367],
      ["near", 364],
      ["month-only", 1],
      ["unknown", 1],
    ],
  );
  assert.equal(result.top[0]?.draftFile, "go.json");
  assert.deepEqual(result.top[0]?.requestNumbers, [7]);
  assert.ok(result.top.every(({ registry, batch }) => registry && batch));
  assert.deepEqual(rankGaps({ ...common, inventory: [...common.inventory].reverse() }).rows, result.rows);
});

test("a matching phase and day must cover the whole inventory range", () => {
  const target = {
    ...inventoryItem("dated", "2027-01-31"),
    coveredBy: {
      event: "scheduled-end-of-life" as const,
      deadline: "2027-01-31",
      vers: "vers:semver/>=2.0.0|<3.0.0",
    },
  };
  const partial = rule("partial", { ecosystem: "database", purl: target.component, vers: "vers:semver/2.0.0" });
  const inputs = { ...common, inventory: [target] };
  const surviving = rankGaps({ ...inputs, registries: [...common.registries, registry("database", [partial])] });
  assert.ok(surviving.rows.some(({ key }) => key === "dated"));
  const complete = { ...partial, vers: target.coveredBy.vers };
  const resolved = rankGaps({ ...inputs, registries: [...common.registries, registry("database", [complete])] });
  assert.ok(!resolved.rows.some(({ key }) => key === "dated"));
});

describe("rank scenarios", () => {
  const inputs = (overrides: Partial<RankInputs> = {}): RankInputs => ({
    asOf,
    registries: [registry("nodejs")],
    runtimes: [],
    sources: new Map(),
    drafts: [],
    inventory: [],
    acknowledged: {},
    baseline: [],
    ...overrides,
  });

  const draft = (ecosystem: string, rules: DraftRegistry["rules"] = []): DraftRegistry => ({
    ecosystem,
    importer: ecosystem,
    observedAt: asOf,
    rules,
    notes: [],
  });

  const inventoryEntry = {
    key: "vendor-boundary",
    component: "pkg:generic/database",
    reason: "Vendor boundary",
    evidence: oldSource,
    registry: "database.json",
    batch: "gaps-to-rules-4" as const,
    boundary: "2026-12-08",
  };

  test("a malformed reference date is rejected before any ranking happens", () => {
    assert.throws(() => rankGaps(inputs({ asOf: "yesterday" })), /requires --as-of YYYY-MM-DD/u);
  });

  test("an importer draft for an unknown registry fails and npm or pypi drafts are ignored", () => {
    assert.throws(
      () => rankGaps(inputs({ drafts: [{ file: "x.json", draft: draft("mystery") }] })),
      /Unknown registry for x\.json: mystery/u,
    );
    const result = rankGaps(
      inputs({
        registries: [registry("npm"), registry("pypi")],
        drafts: [
          { file: "npm.json", draft: draft("npm") },
          { file: "pypi.json", draft: draft("pypi") },
        ],
      }),
    );
    assert.equal(result.rows.length, 0);
  });

  test("open product requests and open issues add urgency while closed issues do not", () => {
    const body = (purl: string) => `### Package URL (purl)\n\n\`${purl}\``;
    const result = rankGaps(
      inputs({
        inventory: [inventoryEntry, { ...inventoryEntry, key: "other", component: "not a purl" }],
        requests: [
          { number: 7, title: "Request", body: body("pkg:generic/database") },
          { number: 8, title: "Unparseable", body: body("nonsense") },
          { number: 9, title: "No body", body: null },
        ],
        issues: [
          { number: 10, body: null, state: "OPEN" },
          { number: 11, body: "x", state: "closed" },
        ],
      }),
    );
    const ranked = result.rows.find((row) => row.key === "vendor-boundary");
    assert.deepEqual(ranked?.requestNumbers, [7]);
    assert.equal(ranked?.daysToBoundary, 10);
    assert.equal(ranked?.score, 366 - 10 + 10 + 1);
    assert.deepEqual(result.rows.find((row) => row.key === "other")?.requestNumbers, []);
    assert.equal(result.top.length, 2);
  });

  test("baseline entries that no longer match the checkout are reported as absent", () => {
    const result = rankGaps(inputs({ baseline: [{ kind: "stale-rule", key: "gone.rule" }] }));
    assert.equal(result.baseline, 1);
    assert.equal(result.absentFromCheckout, 1);
    assert.deepEqual(result.baselineGapsAbsentFromCheckout, [{ kind: "stale-rule", key: "gone.rule" }]);
  });

  test("rule coverage of an inventory entry removes it from the ranking", () => {
    const covering = rule("covering", {
      ecosystem: "database",
      purl: "pkg:generic/database",
      vers: "vers:semver/>=1.0.0|<2.0.0",
      event: "end-of-life",
      deadline: "2026-12-08",
    });
    const entry = {
      ...inventoryEntry,
      coveredBy: { vers: "vers:semver/>=1.0.0|<2.0.0", event: "end-of-life" as const, deadline: "2026-12-08" },
    };
    const covered = rankGaps(inputs({ registries: [registry("database", [covering])], inventory: [entry] }));
    assert.equal(
      covered.rows.some((row) => row.key === entry.key),
      false,
    );
    const uncovered = rankGaps(inputs({ registries: [registry("database")], inventory: [entry] }));
    assert.equal(
      uncovered.rows.some((row) => row.key === entry.key),
      true,
    );
  });

  const wanted = rule("wanted", {
    ecosystem: "go",
    purl: "pkg:golang/example.com/wanted",
    vers: "vers:golang/*",
    event: "deprecated",
    deadline: "2026-12-20",
    sources: [{ title: "Vendor", url: oldSource, accessedAt: asOf }],
  });

  /** The CLI reads registry/, tests/fixtures/importer-reviews/ and the inventory relative to its working directory. */
  async function run(args: string[], files: Record<string, unknown>) {
    const dir = await mkdtemp(join(tmpdir(), "ebb-rank-cli-"));
    await symlink(resolve("registry"), join(dir, "registry"));
    await mkdir(join(dir, "tests/fixtures/importer-reviews"), { recursive: true });
    await mkdir(join(dir, "tools/coverage"), { recursive: true });
    await symlink(resolve("tools/coverage/inventory-gaps.json"), join(dir, "tools/coverage/inventory-gaps.json"));
    await writeFile(
      join(dir, "tests/fixtures/importer-reviews/go.json"),
      JSON.stringify(draft("go", [wanted] as unknown as DraftRegistry["rules"])),
    );
    await writeFile(join(dir, "tests/fixtures/importer-reviews/notes.txt"), "not a draft");
    const paths: Record<string, string> = {};
    for (const [name, value] of Object.entries(files)) {
      paths[name] = join(dir, name);
      await writeFile(paths[name], JSON.stringify(value));
    }
    const resolved = args.map((arg) => (arg.startsWith("@") ? (paths[arg.slice(1)] ?? join(dir, arg.slice(1))) : arg));
    const result = spawnSync(process.execPath, [resolve("dist/tools/coverage/rank.js"), ...resolved], {
      cwd: dir,
      encoding: "utf8",
      maxBuffer: 64 * 1024 * 1024,
    });
    return { dir, result };
  }

  test("the CLI ranks the checkout to stdout and writes the optional output files", { timeout: 120_000 }, async () => {
    const baseline = { gaps: { entries: [{ kind: "stale-rule", key: "no.such.rule" }] } };
    const requests = [{ number: 1, title: "Request", body: "### Package URL (purl)\n\n`pkg:generic/nodejs`" }];
    const issues = [{ number: 2, body: "none", state: "open" }];
    const stdout = await run(["--as-of", "2026-12-07", "--baseline", "@baseline.json"], { "baseline.json": baseline });
    try {
      assert.equal(stdout.result.status, 0, stdout.result.stderr);
      const printed = JSON.parse(stdout.result.stdout) as { asOf: string; absentFromCheckout: number; rows: unknown[] };
      assert.equal(printed.asOf, "2026-12-07");
      assert.equal(printed.absentFromCheckout, 1);
      assert.ok(Array.isArray(printed.rows));
      assert.ok(JSON.stringify(printed.rows).includes("go:wanted"));
    } finally {
      await rm(stdout.dir, { recursive: true, force: true });
    }

    const files = await run(
      [
        "--as-of",
        "2026-12-07",
        "--baseline",
        "@baseline.json",
        "--requests",
        "@requests.json",
        "--issues",
        "@issues.json",
        "--checkout",
        "abc123",
        "--out",
        "@out.json",
        "--top",
        "@top.json",
      ],
      { "baseline.json": baseline, "requests.json": requests, "issues.json": issues },
    );
    try {
      assert.equal(files.result.status, 0, files.result.stderr);
      assert.equal(files.result.stdout, "");
      const out = JSON.parse(await readFile(join(files.dir, "out.json"), "utf8")) as { rows: unknown[] };
      const top = JSON.parse(await readFile(join(files.dir, "top.json"), "utf8")) as {
        asOf: string;
        checkout: string;
        ranked: number;
        rows: unknown[];
      };
      assert.equal(top.asOf, "2026-12-07");
      assert.equal(top.checkout, "abc123");
      assert.equal(top.ranked, out.rows.length);
      assert.ok(top.rows.length <= 20);
    } finally {
      await rm(files.dir, { recursive: true, force: true });
    }
  });

  test("the CLI prints usage and exits 1 without a date or a baseline", async () => {
    for (const args of [
      [],
      ["--as-of", "2026-12-07"],
      ["--baseline", "x.json"],
      ["--as-of", "soon", "--baseline", "x.json"],
    ]) {
      const { dir, result } = await run(args, {});
      try {
        assert.equal(result.status, 1);
        assert.match(result.stderr, /Usage: rank --as-of DAY --baseline FILE/u);
      } finally {
        await rm(dir, { recursive: true, force: true });
      }
    }
  });
});
