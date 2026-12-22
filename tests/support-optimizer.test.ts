import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { test } from "node:test";
import { measureSupportOptimizer } from "../bench/support-optimizer.bench.js";
import type { CompatibilityRow, CompatibilityTable } from "../src/compat.js";
import {
  optimizeSupport,
  type SupportOptimizerComponent,
  type SupportOptimizerOptions,
  type SupportOptimizerTuple,
} from "../src/index.js";
import type { RegistryV2Rule } from "../src/registry.js";
import { versContains } from "../src/vers.js";

const asOf = "2026-12-22";
const day = (offset: number) =>
  new Date(Date.parse(`${asOf}T00:00:00Z`) + offset * 86_400_000).toISOString().slice(0, 10);
const windowForDays = (days: number, from = asOf) => ({ from, to: day(days - 1) });

function row(
  overrides: Partial<CompatibilityRow> & Pick<CompatibilityRow, "subject" | "subjectVers">,
): CompatibilityRow {
  return {
    requires: [],
    kind: "documented",
    source: {
      url: "https://example.com/compatibility",
      title: "Example compatibility",
      accessedAt: asOf,
    },
    ...overrides,
  };
}

function table(rows: CompatibilityRow[]): CompatibilityTable {
  return { schemaVersion: "ebb.compat.v1", rows };
}

function rule(
  fields: Pick<RegistryV2Rule, "id" | "vers" | "event"> & {
    deadline?: string;
    releaseDate?: string;
    lts?: true;
    purl?: string;
    observedAt?: string;
  },
): RegistryV2Rule {
  return {
    id: fields.id,
    ecosystem: "npm",
    purl: fields.purl ?? "pkg:npm/example",
    vers: fields.vers,
    event: fields.event,
    title: fields.id,
    summary: fields.id,
    severity: "high",
    ...(fields.deadline !== undefined ? { deadline: fields.deadline } : {}),
    ...(fields.releaseDate !== undefined ? { releaseDate: fields.releaseDate } : {}),
    ...(fields.lts !== undefined ? { lts: fields.lts } : {}),
    sources: [{ title: "Example", url: "https://example.com/rule" }],
    provenance: {
      observedAt: fields.observedAt ?? "2026-01-01",
      reviewedAt: "2026-01-01",
      reviewer: "test",
      method: "manual",
    },
  };
}

const app = "pkg:generic/app";
const runtime = "pkg:generic/runtime";
const plugin = "pkg:generic/plugin";

test("a 730-day requirement rejects a 729-day intersection until a compatible replacement raises it to 812 days", () => {
  const baseOptions: SupportOptimizerOptions = {
    asOf,
    minDays: 730,
    components: [
      {
        purl: app,
        versions: ["1.0.0"],
        windows: { "1.0.0": [windowForDays(900)] },
      },
      {
        purl: runtime,
        versions: ["1.0.0"],
        windows: { "1.0.0": [windowForDays(729)] },
      },
    ],
    tables: [
      table([
        row({
          subject: app,
          subjectVers: "vers:semver/1.0.0",
          requires: [{ purl: runtime, vers: "vers:semver/>=1.0.0|<2.0.0" }],
        }),
      ]),
    ],
  };
  const rejected = optimizeSupport(baseOptions);
  assert.equal(rejected.status, "infeasible");
  assert.equal(rejected.complete, true);
  assert.equal(rejected.best, null);
  assert.equal(rejected.ranked[0]?.guaranteedDays, 729);
  assert.deepEqual(
    rejected.ranked.map((tuple) => tuple.guaranteedDays),
    [729],
  );

  const replacement = optimizeSupport({
    ...baseOptions,
    components: [
      baseOptions.components[0]!,
      {
        ...baseOptions.components[1]!,
        versions: ["1.0.0", "1.1.0"],
        current: "1.0.0",
        windows: { "1.0.0": [windowForDays(729)], "1.1.0": [windowForDays(812)] },
      },
    ],
  });
  assert.equal(replacement.status, "feasible");
  assert.equal(replacement.complete, true);
  assert.equal(replacement.best?.guaranteedDays, 812);
  assert.deepEqual(replacement.best?.limitingComponent, { purl: runtime, version: "1.1.0", end: day(812) });
  assert.deepEqual(replacement.best?.window, { start: asOf, end: day(812) });
  assert.equal(replacement.best?.changeCount, 1);
  assert.deepEqual(
    replacement.ranked.map((tuple) => [tuple.guaranteedDays, tuple.versions[1]?.version]),
    [
      [812, "1.1.0"],
      [729, "1.0.0"],
    ],
  );
});

test("documented inclusive endpoints become half-open windows and only the segment containing asOf counts", () => {
  const result = optimizeSupport({
    asOf,
    minDays: 0,
    components: [
      {
        purl: app,
        versions: ["1.0.0"],
        windows: {
          "1.0.0": [
            { from: day(-10), to: day(99) },
            { from: day(200), to: day(500) },
          ],
        },
      },
      {
        purl: runtime,
        versions: ["1.0.0"],
        windows: {
          "1.0.0": [
            { from: day(-5), to: day(39) },
            { from: day(40), to: day(300) },
          ],
        },
      },
    ],
    tables: [],
  });
  assert.equal(result.complete, true);
  assert.equal(result.best?.guaranteedDays, 100);
  assert.deepEqual(result.best?.window, { start: day(-5), end: day(100) });
  assert.equal(result.ranked[0]?.limitingComponent.purl, app);
});

test("candidate normalization retains pins and filters by VERS, LTS and evaluation-day windows", () => {
  const pinned = optimizeSupport({
    asOf,
    minDays: 100,
    components: [
      {
        purl: app,
        versions: ["1.0.0", "1.1.0", "2.0.0"],
        vers: "vers:semver/>=1.0.0|<2.0.0",
        pin: "2.0.0",
        windows: { "2.0.0": [windowForDays(812)] },
      },
    ],
    tables: [],
  });
  assert.equal(pinned.best?.versions[0]?.version, "2.0.0");
  assert.equal(pinned.complete, true);

  const missingPin = optimizeSupport({
    asOf,
    minDays: 100,
    components: [
      {
        purl: app,
        versions: ["1.0.0"],
        pin: "9.9.9",
        windows: { "1.0.0": [windowForDays(812)] },
      },
    ],
    tables: [],
  });
  assert.equal(missingPin.best, null);
  assert.equal(missingPin.status, "infeasible");
  assert.equal(missingPin.unknown[0]?.reason, "pin-not-published");

  const filtered = optimizeSupport({
    asOf,
    minDays: 100,
    ltsOnly: true,
    components: [
      {
        purl: app,
        versions: ["1.0.0", "2.0.0", "3.0.0"],
        vers: "vers:semver/>=1.0.0|<3.0.0",
        lts: ["2.0.0"],
        windows: {
          "1.0.0": [windowForDays(812)],
          "2.0.0": [windowForDays(812)],
          "3.0.0": [windowForDays(812)],
        },
      },
    ],
    tables: [],
  });
  assert.equal(filtered.best?.versions[0]?.version, "2.0.0");
  assert.deepEqual(
    filtered.unknown.map(({ version, reason }) => [version, reason]),
    [
      ["1.0.0", "lts-filtered"],
      ["3.0.0", "outside-vers"],
    ],
  );
  assert.equal(filtered.complete, true);

  const ended = optimizeSupport({
    asOf,
    minDays: 0,
    components: [
      {
        purl: app,
        versions: ["1.0.0", "2.0.0", "3.0.0", "4.0.0"],
        windows: {
          "1.0.0": [windowForDays(100)],
          "2.0.0": [{ from: asOf, to: null }],
          "3.0.0": [{ from: day(1), to: day(200) }],
          "4.0.0": [{ from: day(-100), to: day(-1) }],
        },
      },
    ],
    tables: [],
  });
  assert.equal(ended.best?.versions[0]?.version, "1.0.0");
  assert.equal(ended.complete, false);
  assert.deepEqual(
    ended.unknown.map(({ version, reason }) => [version, reason]),
    [
      ["2.0.0", "unknown-end-date"],
      ["3.0.0", "not-yet-supported"],
      ["4.0.0", "support-ended"],
    ],
  );
});

test("numbered release lines take precedence over a wildcard line covering the same version", () => {
  const result = optimizeSupport({
    asOf,
    minDays: 800,
    components: [{ purl: "pkg:npm/example", versions: ["1.5.0"] }],
    rules: [
      rule({
        id: "example.star",
        vers: "vers:semver/*",
        event: "scheduled-end-of-life",
        deadline: day(950),
        releaseDate: day(-100),
      }),
      rule({
        id: "example.line1",
        vers: "vers:semver/>=1.0.0|<2.0.0",
        event: "scheduled-end-of-life",
        deadline: day(900),
        releaseDate: day(-100),
        lts: true,
      }),
    ],
    tables: [],
  });
  assert.equal(result.complete, true);
  assert.equal(result.best?.guaranteedDays, 900);
  assert.equal(result.best?.ltsCount, 1);
});

test("release lines from pick-version supply support windows and reject unknown ends", () => {
  const rules = [
    rule({
      id: "example.line1",
      vers: "vers:semver/>=1.0.0|<2.0.0",
      event: "scheduled-end-of-life",
      deadline: day(1000),
      releaseDate: day(-100),
      lts: true,
    }),
    rule({
      id: "example.line2",
      vers: "vers:semver/>=2.0.0|<3.0.0",
      event: "end-of-life",
    }),
    rule({
      id: "example.line3",
      vers: "vers:semver/>=3.0.0|<4.0.0",
      event: "scheduled-end-of-life",
      deadline: day(900),
      releaseDate: day(10),
    }),
    rule({
      id: "example.line4",
      vers: "vers:semver/>=4.0.0|<5.0.0",
      event: "end-of-life",
      deadline: day(-1),
    }),
    rule({
      id: "example.line5",
      vers: "vers:semver/>=5.0.0|<6.0.0",
      event: "scheduled-end-of-life",
      deadline: day(800),
      purl: "pkg:npm/example",
      observedAt: "2027-01-01",
    }),
  ];
  const result = optimizeSupport({
    asOf,
    minDays: 730,
    components: [
      {
        purl: "pkg:npm/example",
        versions: ["1.5.0", "2.0.0", "3.0.0", "4.0.0", "5.0.0", "9.9.9"],
      },
    ],
    rules,
    tables: [],
  });
  assert.equal(result.best?.versions[0]?.version, "1.5.0");
  assert.equal(result.best?.guaranteedDays, 1000);
  assert.equal(result.best?.ltsCount, 1);
  assert.deepEqual(result.best?.window, { start: day(-100), end: day(1000) });
  assert.equal(result.complete, false);
  assert.deepEqual(
    result.unknown.map(({ version, reason }) => [version, reason]),
    [
      ["2.0.0", "unknown-end-date"],
      ["3.0.0", "not-yet-supported"],
      ["4.0.0", "support-ended"],
      ["5.0.0", "unknown-release-line"],
      ["9.9.9", "unknown-release-line"],
    ],
  );

  const unknownStart = optimizeSupport({
    asOf,
    minDays: 730,
    components: [{ purl: "pkg:npm/example", versions: ["5.0.0"] }],
    rules: [
      rule({
        id: "example.open-start",
        vers: "vers:semver/>=5.0.0|<6.0.0",
        event: "scheduled-end-of-life",
        deadline: day(800),
      }),
    ],
    tables: [],
  });
  assert.equal(unknownStart.best?.guaranteedDays, 800);
  assert.deepEqual(unknownStart.best?.window, { start: asOf, end: day(800) });
});

test("compatibility rows apply AND inside a row and OR between alternatives", () => {
  const result = optimizeSupport({
    asOf,
    minDays: 0,
    components: [
      { purl: app, versions: ["1.0.0"], windows: { "1.0.0": [windowForDays(900)] } },
      {
        purl: runtime,
        versions: ["1.0.0", "2.0.0"],
        windows: { "1.0.0": [windowForDays(850)], "2.0.0": [windowForDays(800)] },
      },
      {
        purl: plugin,
        versions: ["1.0.0", "2.0.0"],
        windows: { "1.0.0": [windowForDays(870)], "2.0.0": [windowForDays(780)] },
      },
    ],
    tables: [
      table([
        row({
          subject: app,
          subjectVers: "vers:semver/1.0.0",
          requires: [
            { purl: runtime, vers: "vers:semver/>=1.0.0|<2.0.0" },
            { purl: plugin, vers: "vers:semver/>=1.0.0|<2.0.0" },
          ],
        }),
        row({
          subject: app,
          subjectVers: "vers:semver/1.0.0",
          requires: [
            { purl: runtime, vers: "vers:semver/>=2.0.0|<3.0.0" },
            { purl: plugin, vers: "vers:semver/>=2.0.0|<3.0.0" },
          ],
        }),
      ]),
    ],
  });
  assert.equal(result.complete, true);
  assert.equal(result.status, "feasible");
  assert.deepEqual(
    result.ranked.map(({ guaranteedDays }) => guaranteedDays),
    [850, 780],
  );
  for (const tuple of result.ranked) {
    const versions = Object.fromEntries(tuple.versions.map(({ purl, version }) => [purl, version]));
    assert.equal(versions[runtime], versions[plugin]);
  }

  const multipleRequirements = optimizeSupport({
    asOf,
    minDays: 0,
    components: [
      { purl: app, versions: ["1.0.0"], windows: { "1.0.0": [windowForDays(900)] } },
      {
        purl: runtime,
        versions: ["1.0.0", "2.0.0"],
        windows: { "1.0.0": [windowForDays(850)], "2.0.0": [windowForDays(800)] },
      },
    ],
    tables: [
      table([
        row({
          subject: app,
          subjectVers: "vers:semver/1.0.0",
          requires: [
            { purl: runtime, vers: "vers:semver/>=1.0.0" },
            { purl: runtime, vers: "vers:semver/<2.0.0" },
          ],
        }),
      ]),
    ],
  });
  assert.equal(multipleRequirements.ranked.length, 1);
  assert.equal(multipleRequirements.ranked[0]?.versions.find(({ purl }) => purl === runtime)?.version, "1.0.0");
});

test("fixed-point pruning separates missing rows, missing counterparts and contradictory rows", () => {
  const baseComponents = (versions: readonly string[]) => [
    { purl: app, versions, windows: Object.fromEntries(versions.map((v) => [v, [windowForDays(812)]])) },
    { purl: runtime, versions: ["1.0.0"], windows: { "1.0.0": [windowForDays(812)] } },
  ];

  const missingRow = optimizeSupport({
    asOf,
    minDays: 0,
    components: baseComponents(["1.0.0", "2.0.0"]),
    tables: [
      table([
        row({
          subject: app,
          subjectVers: "vers:semver/1.0.0",
          requires: [{ purl: runtime, vers: "vers:semver/>=1.0.0" }],
        }),
      ]),
    ],
  });
  assert.equal(missingRow.ranked.length, 1);
  assert.equal(missingRow.complete, false);
  assert.ok(missingRow.unknown.some(({ version, reason }) => version === "2.0.0" && reason === "missing-row"));
  assert.ok(missingRow.conflicts.some(({ version, kind }) => version === "2.0.0" && kind === "missing-row"));

  const missingCounterpart = optimizeSupport({
    asOf,
    minDays: 0,
    components: baseComponents(["1.0.0"]),
    tables: [
      table([
        row({
          subject: app,
          subjectVers: "vers:semver/1.0.0",
          requires: [{ purl: plugin, vers: "vers:semver/>=1.0.0" }],
        }),
      ]),
    ],
  });
  assert.equal(missingCounterpart.ranked.length, 0);
  assert.equal(missingCounterpart.complete, false);
  assert.equal(missingCounterpart.status, "unknown");
  assert.ok(
    missingCounterpart.conflicts.some(
      ({ kind, relatedPurl }) => kind === "missing-counterpart" && relatedPurl === plugin,
    ),
  );

  const contradictory = optimizeSupport({
    asOf,
    minDays: 0,
    components: baseComponents(["1.0.0"]),
    tables: [
      table([
        row({
          subject: app,
          subjectVers: "vers:semver/1.0.0",
          requires: [{ purl: runtime, vers: "vers:semver/>=2.0.0" }],
        }),
      ]),
    ],
  });
  assert.equal(contradictory.ranked.length, 0);
  assert.equal(contradictory.complete, true);
  assert.equal(contradictory.status, "infeasible");
  assert.ok(
    contradictory.conflicts.some(({ kind, relatedPurl }) => kind === "contradictory-row" && relatedPurl === runtime),
  );

  const mutual = optimizeSupport({
    asOf,
    minDays: 0,
    components: baseComponents(["1.0.0"]),
    tables: [
      table([
        row({
          subject: app,
          subjectVers: "vers:semver/1.0.0",
          requires: [{ purl: runtime, vers: "vers:semver/>=1.0.0" }],
        }),
        row({
          subject: runtime,
          subjectVers: "vers:semver/1.0.0",
          requires: [{ purl: app, vers: "vers:semver/>=2.0.0" }],
        }),
      ]),
    ],
  });
  assert.equal(mutual.ranked.length, 0);
  assert.equal(
    mutual.unknown.some(({ reason }) => reason === "no-admissible-counterpart"),
    true,
  );
  assert.equal(
    mutual.conflicts.every(({ kind }) => kind === "contradictory-row"),
    true,
  );
});

test("failed compatibility row alternatives stay visible when another alternative satisfies the candidate", () => {
  const components = [
    { purl: app, versions: ["1.0.0"], windows: { "1.0.0": [windowForDays(812)] } },
    { purl: runtime, versions: ["1.0.0"], windows: { "1.0.0": [windowForDays(812)] } },
  ];
  const missing = optimizeSupport({
    asOf,
    minDays: 0,
    components,
    tables: [
      table([
        row({
          id: "alt-missing",
          subject: app,
          subjectVers: "vers:semver/1.0.0",
          requires: [{ purl: plugin, vers: "vers:semver/>=1.0.0" }],
        }),
        row({
          id: "alt-ok",
          subject: app,
          subjectVers: "vers:semver/1.0.0",
          requires: [{ purl: runtime, vers: "vers:semver/>=1.0.0|<2.0.0" }],
        }),
      ]),
    ],
  });
  assert.equal(missing.ranked.length, 1);
  assert.equal(missing.complete, false);
  assert.ok(
    missing.conflicts.some(({ kind, relatedPurl }) => kind === "missing-counterpart" && relatedPurl === plugin),
  );

  const contradictory = optimizeSupport({
    asOf,
    minDays: 0,
    components,
    tables: [
      table([
        row({
          id: "alt-too-new",
          subject: app,
          subjectVers: "vers:semver/1.0.0",
          requires: [{ purl: runtime, vers: "vers:semver/>=2.0.0" }],
        }),
        row({
          id: "alt-ok",
          subject: app,
          subjectVers: "vers:semver/1.0.0",
          requires: [{ purl: runtime, vers: "vers:semver/>=1.0.0|<2.0.0" }],
        }),
      ]),
    ],
  });
  assert.equal(contradictory.ranked.length, 1);
  assert.ok(
    contradictory.conflicts.some(({ kind, relatedPurl }) => kind === "contradictory-row" && relatedPurl === runtime),
  );
});

test("compatibility rows respect observation, effectiveness, scope and documented precedence", () => {
  const documentedRequirement = row({
    subject: app,
    subjectVers: "vers:semver/1.0.0",
    requires: [{ purl: runtime, vers: "vers:semver/>=1.0.0|<2.0.0" }],
    effectiveFrom: day(-1),
    effectiveTo: day(1),
    observedAt: day(0),
    source: { url: "https://example.com/doc", title: "Documented", accessedAt: day(-5) },
  });
  const declaredRequirement = row({
    subject: app,
    subjectVers: "vers:semver/1.0.0",
    requires: [{ purl: runtime, vers: "vers:semver/>=2.0.0|<3.0.0" }],
    kind: "declared",
    observedAt: day(0),
    source: { url: "https://example.com/declared", title: "Declared", accessedAt: day(-5) },
  });
  const components = [
    { purl: app, versions: ["1.0.0"], windows: { "1.0.0": [windowForDays(812)] } },
    {
      purl: runtime,
      versions: ["1.0.0", "2.0.0"],
      windows: { "1.0.0": [windowForDays(800)], "2.0.0": [windowForDays(850)] },
    },
  ];
  const documented = optimizeSupport({
    asOf,
    minDays: 0,
    components,
    tables: [table([declaredRequirement, documentedRequirement])],
  });
  assert.equal(documented.ranked.length, 1);
  assert.equal(documented.ranked[0]?.versions.find(({ purl }) => purl === runtime)?.version, "1.0.0");

  const declaredOnly = optimizeSupport({
    asOf,
    minDays: 0,
    evidence: "declared",
    components,
    tables: [table([declaredRequirement, documentedRequirement])],
  });
  assert.equal(declaredOnly.ranked.length, 1);
  assert.equal(declaredOnly.ranked[0]?.versions.find(({ purl }) => purl === runtime)?.version, "2.0.0");

  const otherScope = optimizeSupport({
    asOf,
    minDays: 0,
    scope: "deployment",
    components,
    tables: [table([documentedRequirement])],
  });
  assert.equal(otherScope.ranked.length, 0);
  assert.ok(otherScope.unknown.some(({ reason }) => reason === "missing-row"));

  const lateObservation = optimizeSupport({
    asOf,
    minDays: 0,
    observedAt: day(-1),
    components,
    tables: [table([documentedRequirement])],
  });
  assert.ok(lateObservation.unknown.some(({ reason }) => reason === "missing-row"));

  const notEffective = optimizeSupport({
    asOf: day(5),
    minDays: 0,
    components: components.map((component) => ({
      ...component,
      windows: Object.fromEntries(
        Object.entries(component.windows).map(([version, windows]) => [
          version,
          windows.map((window) => ({ from: window.from, to: day(1000) })),
        ]),
      ),
    })),
    tables: [table([documentedRequirement])],
  });
  assert.ok(notEffective.unknown.some(({ reason }) => reason === "missing-row"));
});

test("ranking breaks ties by guaranteed days, LTS preference, change count and canonical identity", () => {
  const lts = optimizeSupport({
    asOf,
    minDays: 0,
    components: [
      {
        purl: app,
        versions: ["1.0.0", "2.0.0"],
        current: "1.0.0",
        lts: ["1.0.0"],
        windows: { "1.0.0": [windowForDays(800)], "2.0.0": [windowForDays(800)] },
      },
      {
        purl: runtime,
        versions: ["1.0.0", "2.0.0"],
        current: "1.0.0",
        lts: ["1.0.0"],
        windows: { "1.0.0": [windowForDays(800)], "2.0.0": [windowForDays(800)] },
      },
    ],
    tables: [],
  });
  assert.deepEqual(
    lts.ranked.map(({ identity }) => identity),
    [
      `${app}@1.0.0,${runtime}@1.0.0`,
      `${app}@1.0.0,${runtime}@2.0.0`,
      `${app}@2.0.0,${runtime}@1.0.0`,
      `${app}@2.0.0,${runtime}@2.0.0`,
    ],
  );

  const changes = optimizeSupport({
    asOf,
    minDays: 0,
    components: [
      {
        purl: app,
        versions: ["1.0.0", "2.0.0"],
        current: "2.0.0",
        windows: { "1.0.0": [windowForDays(800)], "2.0.0": [windowForDays(800)] },
      },
      {
        purl: runtime,
        versions: ["1.0.0", "2.0.0"],
        current: "2.0.0",
        windows: { "1.0.0": [windowForDays(800)], "2.0.0": [windowForDays(800)] },
      },
    ],
    tables: [],
  });
  assert.equal(changes.ranked[0]?.identity, `${app}@2.0.0,${runtime}@2.0.0`);
  assert.equal(changes.ranked[0]?.changeCount, 0);
  assert.equal(changes.ranked.at(-1)?.changeCount, 2);

  const daysFirst = optimizeSupport({
    asOf,
    minDays: 0,
    components: [
      {
        purl: app,
        versions: ["1.0.0", "2.0.0"],
        lts: ["2.0.0"],
        windows: { "1.0.0": [windowForDays(810)], "2.0.0": [windowForDays(800)] },
      },
    ],
    tables: [],
  });
  assert.equal(daysFirst.ranked[0]?.versions[0]?.version, "1.0.0");
});

test("the pruned search matches exhaustive enumeration on small domains", () => {
  const components: SupportOptimizerOptions["components"] = [
    {
      purl: app,
      versions: ["1.0.0", "1.1.0", "2.0.0"],
      windows: {
        "1.0.0": [windowForDays(700)],
        "1.1.0": [windowForDays(812)],
        "2.0.0": [windowForDays(900)],
      },
      lts: ["1.0.0", "1.1.0"],
      current: "1.0.0",
    },
    {
      purl: runtime,
      versions: ["1.0.0", "2.0.0", "3.0.0"],
      windows: {
        "1.0.0": [windowForDays(600)],
        "2.0.0": [windowForDays(800)],
        "3.0.0": [windowForDays(950)],
      },
      lts: ["3.0.0"],
      current: "2.0.0",
    },
  ];
  const tables = [
    table([
      row({
        subject: app,
        subjectVers: "vers:semver/>=1.0.0|<1.1.0|>=2.0.0|<3.0.0",
        requires: [{ purl: runtime, vers: "vers:semver/>=2.0.0|<4.0.0" }],
      }),
      row({
        subject: app,
        subjectVers: "vers:semver/>=1.1.0|<2.0.0",
        requires: [{ purl: runtime, vers: "vers:semver/>=1.0.0|<3.0.0" }],
      }),
    ]),
  ];
  const result = optimizeSupport({ asOf, minDays: 730, components, tables });

  const rows = tables[0]!.rows;
  const covers = (range: string, version: string) => {
    try {
      return versContains(range, version);
    } catch {
      return false;
    }
  };
  const compatible = (versions: Map<string, string>) => {
    const appVersion = versions.get(app)!;
    const available = rows.filter((entry) => covers(entry.subjectVers, appVersion));
    return available.some((entry) =>
      entry.requires.every((requirement) => {
        const version = versions.get(requirement.purl);
        return version !== undefined && covers(requirement.vers, version);
      }),
    );
  };
  const oracle: SupportOptimizerTuple[] = [];
  for (const appVersion of components[0]!.versions) {
    for (const runtimeVersion of components[1]!.versions) {
      const versions = new Map([
        [app, appVersion],
        [runtime, runtimeVersion],
      ]);
      if (!compatible(versions)) continue;
      const endByPurl = new Map<string, string>();
      for (const [purl, version] of versions) {
        const windows = components
          .find((component) => component.purl === purl)!
          .windows?.[version]?.map((window) => {
            const end = new Date(Date.parse(`${window.to}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
            return { start: window.from, end };
          });
        if (!windows?.length) continue;
        endByPurl.set(purl, windows.sort((left, right) => (left.end < right.end ? 1 : -1))[0]!.end);
      }
      const endDay = [...endByPurl.values()].sort()[0]!;
      const guaranteedDays = Math.round(
        (Date.parse(`${endDay}T00:00:00Z`) - Date.parse(`${asOf}T00:00:00Z`)) / 86_400_000,
      );
      const limitingEntry = [...endByPurl.entries()]
        .filter(([, end]) => end === endDay)
        .map(([purl]) => purl)
        .sort()[0]!;
      const selection = [...versions.entries()]
        .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
        .map(([purl, version]) => ({ purl, version }));
      const ltsCount =
        (components[0]!.lts?.includes(appVersion) ? 1 : 0) + (components[1]!.lts?.includes(runtimeVersion) ? 1 : 0);
      const changeCount =
        (components[0]!.current === appVersion ? 0 : 1) + (components[1]!.current === runtimeVersion ? 0 : 1);
      oracle.push({
        rank: 0,
        identity: selection.map(({ purl, version }) => `${purl}@${version}`).join(","),
        versions: selection,
        guaranteedDays,
        window: { start: asOf, end: endDay },
        limitingComponent: { purl: limitingEntry, version: versions.get(limitingEntry)!, end: endDay },
        ltsCount,
        changeCount,
      });
    }
  }
  oracle.sort(
    (left, right) =>
      right.guaranteedDays - left.guaranteedDays ||
      right.ltsCount - left.ltsCount ||
      left.changeCount - right.changeCount ||
      (left.identity < right.identity ? -1 : left.identity > right.identity ? 1 : 0),
  );
  oracle.forEach((tuple, index) => {
    (tuple as { rank: number }).rank = index + 1;
  });
  assert.deepEqual(result.ranked, oracle);
  assert.equal(result.complete, true);
  assert.equal(result.unknown.length, 0);
});

test("smallest-domain search order and state budget bound work explicitly", () => {
  const components: SupportOptimizerOptions["components"] = [
    {
      purl: app,
      versions: ["1.0.0"],
      windows: { "1.0.0": [windowForDays(812)] },
    },
    {
      purl: runtime,
      versions: ["1.0.0", "1.1.0", "1.2.0", "1.3.0"],
      windows: {
        "1.0.0": [windowForDays(812)],
        "1.1.0": [windowForDays(812)],
        "1.2.0": [windowForDays(812)],
        "1.3.0": [windowForDays(812)],
      },
    },
  ];
  const ordered = optimizeSupport({ asOf, minDays: 0, components, tables: [] });
  assert.equal(ordered.visitedStates, 6);
  assert.equal(ordered.complete, true);
  assert.equal(ordered.ranked.length, 4);

  const exhausted = optimizeSupport({ asOf, minDays: 0, components, tables: [], maxStates: 4 });
  assert.equal(exhausted.complete, false);
  assert.equal(exhausted.visitedStates, 4);
  assert.equal(exhausted.ranked.length, 2);
  assert.equal(exhausted.status, "feasible");
  assert.match(exhausted.reason, /not proven/u);

  const fourDomains = {
    asOf,
    minDays: 0,
    components: [
      { purl: app, versions: ["1.0.0"], windows: { "1.0.0": [windowForDays(900)] } },
      {
        purl: runtime,
        versions: ["1.0.0", "2.0.0"],
        windows: { "1.0.0": [windowForDays(800)], "2.0.0": [windowForDays(810)] },
      },
    ],
    tables: [],
  };
  const full = optimizeSupport(fourDomains);
  const budgeted = optimizeSupport({ ...fourDomains, maxStates: 2 });
  assert.equal(full.complete, true);
  assert.equal(full.ranked.length, 2);
  assert.equal(budgeted.complete, false);
  assert.equal(budgeted.visitedStates, 2);
  assert.ok(budgeted.ranked.length < full.ranked.length);
});

test("ltsOnly excludes non-LTS candidates before resolving windows and release lines", () => {
  const explicit = optimizeSupport({
    asOf,
    minDays: 100,
    ltsOnly: true,
    components: [
      {
        purl: app,
        versions: ["1.0.0", "2.0.0"],
        lts: ["1.0.0"],
        windows: { "1.0.0": [windowForDays(812)] },
      },
    ],
    tables: [],
  });
  assert.equal(explicit.complete, true);
  assert.equal(explicit.best?.versions[0]?.version, "1.0.0");
  assert.deepEqual(
    explicit.unknown.map(({ version, reason }) => [version, reason]),
    [["2.0.0", "lts-filtered"]],
  );

  const release = optimizeSupport({
    asOf,
    minDays: 100,
    ltsOnly: true,
    components: [{ purl: "pkg:npm/example", versions: ["1.5.0", "2.5.0"] }],
    rules: [
      rule({
        id: "example.line1",
        vers: "vers:semver/>=1.0.0|<2.0.0",
        event: "scheduled-end-of-life",
        deadline: day(800),
        releaseDate: day(-100),
        lts: true,
      }),
      rule({
        id: "example.line2",
        vers: "vers:semver/>=2.0.0|<3.0.0",
        event: "end-of-life",
      }),
    ],
    tables: [],
  });
  assert.equal(release.complete, true);
  assert.equal(release.best?.versions[0]?.version, "1.5.0");
  assert.equal(release.best?.ltsCount, 1);
  assert.deepEqual(
    release.unknown.map(({ version, reason }) => [version, reason]),
    [["2.5.0", "lts-filtered"]],
  );
});

test("same-lineage supersession removes old rows and cross-lineage supersession is rejected", () => {
  const components = [
    { purl: app, versions: ["1.0.0"], windows: { "1.0.0": [windowForDays(900)] } },
    {
      purl: runtime,
      versions: ["1.0.0", "2.0.0"],
      windows: { "1.0.0": [windowForDays(900)], "2.0.0": [windowForDays(900)] },
    },
  ];
  const sharedSource = {
    url: "https://example.com/compatibility",
    title: "Example compatibility",
    accessedAt: asOf,
    id: "vendor-docs",
    lineage: "vendor-docs",
  };
  const superseded = optimizeSupport({
    asOf,
    minDays: 0,
    components,
    tables: [
      table([
        row({
          id: "claim-old",
          subject: app,
          subjectVers: "vers:semver/>=1.0.0|<2.0.0",
          requires: [{ purl: runtime, vers: "vers:semver/>=1.0.0|<2.0.0" }],
          source: sharedSource,
        }),
        row({
          id: "claim-new",
          supersedes: "claim-old",
          subject: app,
          subjectVers: "vers:semver/>=1.0.0|<2.0.0",
          requires: [{ purl: runtime, vers: "vers:semver/>=2.0.0|<3.0.0" }],
          source: sharedSource,
        }),
      ]),
    ],
  });
  assert.equal(superseded.complete, true);
  assert.equal(superseded.ranked.length, 1);
  assert.equal(superseded.best?.identity, `${app}@1.0.0,${runtime}@2.0.0`);

  const crossed = optimizeSupport({
    asOf,
    minDays: 0,
    components,
    tables: [
      table([
        row({
          id: "claim-old",
          subject: app,
          subjectVers: "vers:semver/>=1.0.0|<2.0.0",
          requires: [{ purl: runtime, vers: "vers:semver/>=1.0.0|<2.0.0" }],
          source: {
            url: "https://example.com/compatibility",
            title: "Example compatibility",
            accessedAt: asOf,
            id: "vendor-a",
            lineage: "lineage-a",
          },
        }),
        row({
          id: "claim-new",
          supersedes: "claim-old",
          subject: app,
          subjectVers: "vers:semver/>=1.0.0|<2.0.0",
          requires: [{ purl: runtime, vers: "vers:semver/>=2.0.0|<3.0.0" }],
          source: {
            url: "https://example.com/compatibility",
            title: "Example compatibility",
            accessedAt: asOf,
            id: "vendor-b",
            lineage: "lineage-b",
          },
        }),
      ]),
    ],
  });
  assert.equal(crossed.ranked.length, 1);
  assert.equal(crossed.best?.identity, `${app}@1.0.0,${runtime}@1.0.0`);
});

test("component strings must contain a non-whitespace character", () => {
  const component: SupportOptimizerComponent = {
    purl: app,
    versions: ["1.0.0"],
    windows: { "1.0.0": [windowForDays(10)] },
  };
  const base = {
    asOf,
    minDays: 0,
    tables: [],
    components: [component],
  };
  assert.throws(() => optimizeSupport({ ...base, components: [{ ...component, purl: " " }] }), TypeError);
  assert.throws(() => optimizeSupport({ ...base, components: [{ ...component, versions: [" "] }] }), TypeError);
  assert.throws(() => optimizeSupport({ ...base, components: [{ ...component, current: " " }] }), TypeError);
  assert.throws(() => optimizeSupport({ ...base, components: [{ ...component, pin: " " }] }), TypeError);
  assert.throws(() => optimizeSupport({ ...base, components: [{ ...component, vers: " " }] }), TypeError);
  assert.throws(() => optimizeSupport({ ...base, components: [{ ...component, lts: [" "] }] }), TypeError);
  assert.throws(() => optimizeSupport({ ...base, components: [{ ...component, pin: "1.0.0", vers: " " }] }), TypeError);
  assert.throws(
    () => optimizeSupport({ ...base, components: [{ ...component, pin: "1.0.0", vers: "not-a-range" }] }),
    /VERS must start with/u,
  );
  assert.throws(
    () => optimizeSupport({ ...base, components: [{ ...component, vers: "vers:semver/>=garbage" }] }),
    /Invalid semver version/u,
  );
  assert.throws(() => optimizeSupport({ ...base, components: [{ ...component, windows: [] as never }] }), TypeError);

  const prototypeKey = optimizeSupport({
    asOf,
    minDays: 0,
    components: [
      {
        purl: app,
        versions: ["constructor"],
        vers: "vers:lexicographic/*",
        windows: {},
      },
    ],
    tables: [],
  });
  assert.deepEqual(
    prototypeKey.unknown.map(({ version, reason }) => [version, reason]),
    [["constructor", "no-support-window"]],
  );
});

test("explicit windows reject ends that overflow four-digit UTC days", () => {
  assert.throws(
    () =>
      optimizeSupport({
        asOf,
        minDays: 0,
        components: [
          {
            purl: app,
            versions: ["1.0.0"],
            windows: { "1.0.0": [{ from: asOf, to: "9999-12-31" }] },
          },
        ],
        tables: [],
      }),
    (error: unknown) => error instanceof Error && /exceeds four-digit UTC days/u.test(error.message),
  );
});

test("the frozen exhaustive oracle matches the bounded search and reports memory", () => {
  const summary = measureSupportOptimizer(3);
  assert.equal(summary.matchesOracle, true);
  assert.equal(summary.rankedCount, summary.oracleCount);
  assert.ok(summary.visitedStates > 0);
  assert.ok(summary.peakRssKiB > 0);
  assert.equal(summary.medianMs >= 0, true);
});

test("explicit inputs evaluate offline without reading bundled compatibility tables", () => {
  const entry = new URL("../src/index.js", import.meta.url).href;
  execFileSync(process.execPath, [
    "--input-type=module",
    "--eval",
    `
    import assert from "node:assert/strict";
    import fs from "node:fs";
    import { syncBuiltinESMExports } from "node:module";
    const { optimizeSupport } = await import(${JSON.stringify(entry)});
    fs.readdirSync = () => { throw new Error("bundled table was read"); };
    fs.readFileSync = () => { throw new Error("bundled table was read"); };
    syncBuiltinESMExports();
    const components = [{
      purl: "pkg:generic/app",
      versions: ["1.0.0"],
      windows: { "1.0.0": [{ from: "2026-12-22", to: "2029-03-12" }] },
    }];
    assert.throws(
      () => optimizeSupport({ asOf: "2026-12-22", minDays: 730, components }),
      /bundled table was read/,
    );
    const result = optimizeSupport({
      asOf: "2026-12-22",
      minDays: 730,
      components,
      tables: [],
    });
    assert.equal(result.best.guaranteedDays, 812);
    assert.equal(result.complete, true);
  `,
  ]);
});
