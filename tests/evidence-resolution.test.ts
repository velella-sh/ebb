import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  createCompatibilityReader,
  documentedSupport,
  firstSupporting,
  replayEvidence,
  resolveEvidence,
  supports,
  type CompatibilityRow,
  type CompatibilityTable,
} from "../src/compat.js";

const django = "pkg:pypi/django";
const python = "pkg:generic/python";
const source = (id: string, lineage: string, accessedAt = "2026-11-28") => ({
  id,
  lineage,
  url: `https://docs.example.test/${id}`,
  title: `Source ${id}`,
  accessedAt,
});
const row = (overrides: Partial<CompatibilityRow>): CompatibilityRow => ({
  subject: django,
  subjectVers: "vers:pypi/>=5.2|<5.3",
  requires: [{ purl: python, vers: "vers:pypi/>=3.10|<3.15" }],
  kind: "documented",
  source: source("docs", "django-docs"),
  ...overrides,
});
const table = (rows: CompatibilityRow[]): CompatibilityTable => ({ schemaVersion: "ebb.compat.v1", rows });

test("explicit documented support separates installability from official support", () => {
  assert.equal(documentedSupport(django, "5.2.7", python, "3.14").status, "not-supported");
  const boundary = documentedSupport(django, "5.2.8", python, "3.14");
  assert.equal(boundary.status, "supported");
  assert.ok("row" in boundary && boundary.row.kind === "documented");
  assert.equal(boundary.resolution?.status, "supported");
  assert.ok(boundary.resolution?.sourceIds.length);

  const first = firstSupporting(django, python, "3.14", { evidence: "documented" });
  assert.ok(first.status === "supported");
  assert.equal(first.version, "5.2.8");
  assert.equal(first.row.kind, "documented");

  const legacy = firstSupporting(django, python, "3.14");
  assert.ok(legacy.status === "supported");
  assert.equal(legacy.version, "2.0a1");
  assert.equal(legacy.row.kind, "declared");

  const declared = supports(django, "5.2.7", python, "3.14", { evidence: "declared" });
  assert.equal(declared.status, "supported");
  assert.ok("row" in declared && declared.row.kind === "declared");
  const filtered = resolveEvidence(table([row({ source: source("pypi", "pypi-django"), kind: "declared" })]), {
    subject: django,
    version: "5.2.7",
    runtime: python,
    runtimeVersion: "3.14",
    evidence: "documented",
  });
  assert.equal(filtered.status, "unknown");
  assert.equal(
    filtered.reason,
    "no applicable documented evidence; installability metadata does not establish documented support",
  );
  assert.equal(filtered.rejected[0]?.disposition, "filtered");
  assert.equal(filtered.rejected[0]?.sourceId, "pypi");
});

test("documented support rejects prereleases and missing upper bounds", () => {
  const prerelease = supports(django, "5.2.8", python, "3.14.0rc1", { evidence: "documented" });
  assert.equal(prerelease.status, "unknown");
  assert.match(prerelease.resolution?.reason ?? "", /prerelease/);
  assert.equal(firstSupporting(django, python, "3.14.0rc1", { evidence: "documented" }).status, "unknown");
  assert.equal(supports(django, "5.2.8", python, "3.14", { evidence: "documented" }).status, "supported");

  const loose = resolveEvidence(
    table([
      row({
        source: source("pypi", "pypi-django"),
        kind: "declared",
        subjectVers: "vers:pypi/>=5.2.7",
        requires: [{ purl: python, vers: "vers:pypi/>=3.10" }],
      }),
    ]),
    {
      subject: django,
      version: "5.2.7",
      runtime: python,
      runtimeVersion: "3.14",
      evidence: "documented",
    },
  );
  assert.equal(loose.status, "unknown");
  assert.equal(loose.accepted.length, 0);
  assert.equal(loose.rejected[0]?.reason.includes("filtered"), true);
});

test("groups claims by subject, range, kind and scope and orders effective and observed time separately", () => {
  const claims = table([
    row({
      id: "claim-a",
      source: source("docs-a", "lineage-a"),
      scope: "runtime",
      effectiveFrom: "2026-10-01",
      observedAt: "2026-11-01",
    }),
    row({
      id: "claim-b",
      source: source("docs-b", "lineage-b"),
      scope: "runtime",
      effectiveFrom: "2026-10-01",
      observedAt: "2026-11-01",
    }),
  ]);
  const query = {
    subject: django,
    version: "5.2.8",
    runtime: python,
    runtimeVersion: "3.14",
  } as const;
  const early = resolveEvidence(claims, { ...query, asOf: "2026-09-15", observedAt: "2026-12-01" });
  assert.equal(early.status, "unknown");
  assert.ok(early.rejected.every((claim) => claim.disposition === "not-effective"));
  const unknownYet = resolveEvidence(claims, { ...query, asOf: "2026-10-15", observedAt: "2026-10-15" });
  assert.equal(unknownYet.status, "unknown");
  assert.ok(unknownYet.rejected.every((claim) => claim.disposition === "unobserved"));
  const active = resolveEvidence(claims, { ...query, asOf: "2026-10-15", observedAt: "2026-12-01" });
  assert.equal(active.status, "supported");
  assert.equal(active.accepted.length, 2);
  assert.equal(active.accepted[0]?.group, active.accepted[1]?.group);
  assert.deepEqual(active.sourceIds, ["docs-a", "docs-b"]);

  const otherScope = resolveEvidence(claims, { ...query, scope: "container" });
  assert.equal(otherScope.status, "unknown");
  assert.equal(otherScope.rejected.length, 0);
});

test("conflicting equally authoritative claims remain unresolved and rejected sources keep reasons", () => {
  const conflict = resolveEvidence(
    table([
      row({ id: "supports", source: source("docs-a", "lineage-a") }),
      row({
        id: "excludes",
        source: source("docs-b", "lineage-b"),
        requires: [{ purl: python, vers: "vers:pypi/>=3.10|<3.14" }],
      }),
    ]),
    { subject: django, version: "5.2.8", runtime: python, runtimeVersion: "3.14", evidence: "documented" },
  );
  assert.equal(conflict.status, "unresolved");
  assert.equal(conflict.accepted.length, 0);
  assert.deepEqual(conflict.unresolved.map((claim) => claim.id).sort(), ["excludes", "supports"]);
  assert.ok(conflict.unresolved.every((claim) => /conflicts/.test(claim.reason)));
  assert.deepEqual(conflict.supporting, ["docs-a"]);
  assert.deepEqual(conflict.opposing, ["docs-b"]);

  const precedence = resolveEvidence(
    table([
      row({ id: "documented", source: source("docs-a", "lineage-a") }),
      row({
        id: "declared",
        kind: "declared",
        source: source("pypi", "pypi"),
        requires: [{ purl: python, vers: "vers:pypi/>=3.10" }],
      }),
    ]),
    { subject: django, version: "5.2.8", runtime: python, runtimeVersion: "3.14" },
  );
  assert.equal(precedence.status, "supported");
  assert.equal(precedence.accepted[0]?.id, "documented");
  const rejected = precedence.rejected.find((claim) => claim.id === "declared");
  assert.match(rejected?.reason ?? "", /documented evidence takes precedence/);
});

test("revisions supersede only inside their source lineage and withdrawals invalidate decisions", () => {
  const lineage = table([
    row({ id: "r1", revision: "1", source: source("docs", "django-docs") }),
    row({
      id: "r2",
      revision: "2",
      supersedes: "1",
      source: source("docs", "django-docs"),
      requires: [{ purl: python, vers: "vers:pypi/>=3.10|<3.14" }],
    }),
  ]);
  const superseded = resolveEvidence(lineage, {
    subject: django,
    version: "5.2.8",
    runtime: python,
    runtimeVersion: "3.14",
  });
  assert.equal(superseded.status, "not-supported");
  assert.equal(superseded.accepted[0]?.id, "r2");
  const history = superseded.rejected.find((claim) => claim.id === "r1");
  assert.equal(history?.disposition, "superseded");
  assert.match(history?.reason ?? "", /r2/);

  const crossLineage = resolveEvidence(
    table([
      row({ id: "r1", revision: "1", source: source("docs-a", "lineage-a") }),
      row({
        id: "other",
        revision: "2",
        supersedes: "1",
        source: source("docs-b", "lineage-b"),
        requires: [{ purl: python, vers: "vers:pypi/>=3.10|<3.14" }],
      }),
    ]),
    { subject: django, version: "5.2.8", runtime: python, runtimeVersion: "3.14" },
  );
  assert.equal(crossLineage.status, "supported");
  assert.equal(crossLineage.accepted[0]?.id, "r1");
  const rejected = crossLineage.rejected.find((claim) => claim.id === "other");
  assert.equal(rejected?.disposition, "rejected");
  assert.match(rejected?.reason ?? "", /crosses source lineage/);

  const withdrawn = resolveEvidence(
    table([row({ id: "gone", withdrawn: true, source: source("docs", "django-docs") })]),
    { subject: django, version: "5.2.8", runtime: python, runtimeVersion: "3.14" },
  );
  assert.equal(withdrawn.status, "unknown");
  assert.equal(withdrawn.rejected[0]?.disposition, "withdrawn");
});

test("replay handles archived observations and reordered inputs deterministically", async () => {
  const active = row({
    id: "claim",
    effectiveFrom: "2025-01-01",
    source: source("docs", "django-docs", "2025-01-01"),
  });
  const archived = [
    { observedAt: "2026-01-01", tables: [table([active])] },
    {
      observedAt: "2026-06-01",
      tables: [table([{ ...active, withdrawn: true, observedAt: "2026-05-01" }])],
    },
  ];
  const query = {
    subject: django,
    version: "5.2.8",
    runtime: python,
    runtimeVersion: "3.14",
    evidence: "documented",
  } as const;
  const replay = replayEvidence([...archived].reverse(), query);
  assert.deepEqual(
    replay.observations.map(({ observedAt, resolution }) => [observedAt, resolution.status]),
    [
      ["2026-01-01", "supported"],
      ["2026-06-01", "unknown"],
    ],
  );

  const fixture = JSON.parse(
    await readFile("registry/tables/runtime-support.compat.json", "utf8"),
  ) as CompatibilityTable;
  const declared = JSON.parse(
    await readFile("registry/tables/runtime-support-declared.compat.json", "utf8"),
  ) as CompatibilityTable;
  const nonDjango = table([...fixture.rows, ...declared.rows].filter(({ subject }) => subject !== django));
  const djangoQuery = {
    subject: django,
    version: "5.2.7",
    runtime: python,
    runtimeVersion: "3.14",
    asOf: "2026-12-01",
  } as const;
  const documented = resolveEvidence([fixture, declared, nonDjango], djangoQuery);
  const reversed = resolveEvidence(
    [nonDjango, { ...declared, rows: [...declared.rows].reverse() }, { ...fixture, rows: [...fixture.rows].reverse() }],
    djangoQuery,
  );
  assert.deepEqual(reversed, documented);
  assert.equal(documented.status, "not-supported");
  assert.ok(documented.rejected.some((claim) => /takes precedence/.test(claim.reason)));
  assert.equal(documented.accepted[0]?.observedAt, "2026-11-28");

  const reader = createCompatibilityReader([fixture, declared]);
  const direct = reader.resolve({
    subject: django,
    version: "5.2.8",
    runtime: python,
    runtimeVersion: "3.14",
    evidence: "documented",
  });
  assert.equal(direct.status, "supported");
  assert.equal(direct.accepted[0]?.kind, "documented");
});
