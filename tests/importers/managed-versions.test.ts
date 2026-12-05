import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { parsePurl } from "../../src/purl.js";
import { auditManagedDuplicates, managedCoverage, replayManagedVendor } from "../../tools/coverage/managed-versions.js";
import { exactScheduleDay, readCalendars, readManagedSchedules } from "../../tools/importers/managed-calendars.js";
import { draftManagedRules, managedImporter } from "../../tools/importers/managed-draft.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { runImporter } from "../../tools/importers/run.js";
import { PENDING_REVIEWER } from "../../tools/importers/types.js";

for (const vendor of ["aws", "google", "azure"] as const) {
  test(`${vendor}: recorded official schedules preserve distinct support phases and evidence`, async () => {
    const { readAt, results } = await replayManagedVendor(vendor);
    assert.equal(readAt, "2026-12-05");
    assert.equal(results.length, { aws: 8, google: 4, azure: 3 }[vendor]);
    for (const { calendar, rows } of results) {
      assert.equal(rows.filter((row) => row.standard || row.extended).length, calendar.baseline.datedRows);
    }
    assert.ok(
      results.every(({ rows }) => rows.length > 0 && rows.every((row) => row.url.startsWith("https://") && row.text)),
    );
    const dates = Object.fromEntries(
      results.map(({ calendar, rows }) => [
        calendar.purl,
        rows.filter((row) => row.version === { aws: "1.32", google: "1.31", azure: "1.29" }[vendor]),
      ]),
    );
    if (vendor === "aws") {
      const row = dates["pkg:generic/amazon-eks"]?.[0];
      assert.equal(row?.standard, "2026-03-23");
      assert.equal(row?.extended, "2027-03-23");
      assert.ok(!results[0]?.rows.some((entry) => entry.version === "1.31"));
      const postgres = results.find((result) => result.calendar.purl === "pkg:generic/aws-rds/postgres")!;
      assert.equal(postgres.rows.find((row) => row.version === "9.6")?.vers, "vers:intdot/>=9.6|<9.7");
    } else if (vendor === "google") {
      const row = dates["pkg:generic/google-gke"]?.[0];
      assert.equal(row?.standard, "2026-01-16");
      assert.equal(row?.extended, "2026-10-22");
    } else {
      const row = dates["pkg:generic/azure-aks"]?.[0];
      assert.equal(row?.standardText, "Mar 2025");
      assert.equal(row?.extendedText, "Apr 2026");
      assert.equal(row?.standard, undefined);
      assert.equal(row?.extended, undefined);
    }
    const { rules } = draftManagedRules(results, new Date(`${readAt}T00:00:00Z`));
    assert.ok(rules.length > 0);
    assert.equal(new Set(rules.map((rule) => rule.id)).size, rules.length);
    assert.ok(rules.every((rule) => rule.sources.every((source) => source.archiveUrl === undefined)));
  });

  test(`${vendor}: changed required header fails the complete read`, async () => {
    const calendars = await readCalendars();
    const first = calendars.find((calendar) => calendar.vendor === vendor)!.tables[0]!;
    const recording = await readRecording(`tests/importers/recordings/managed-${vendor}.json`);
    const context = replayContext(recording);
    await assert.rejects(
      readManagedSchedules(
        vendor,
        {
          now: new Date("2026-12-05T00:00:00Z"),
          async fetchText(url, options) {
            return url === first.url
              ? "<table><tr><th>Changed heading</th></tr></table>"
              : context.fetchText(url, options);
          },
        },
        calendars,
      ),
      /expected calendar table or product rows missing/,
    );
  });
}

test("calendar inventory has one canonical PURL and one target registry per product", async () => {
  const calendars = await readCalendars();
  assert.equal(calendars.length, 15);
  assert.equal(new Set(calendars.map((calendar) => calendar.purl)).size, 15);
  for (const calendar of calendars) {
    assert.equal(parsePurl(calendar.purl).type, "generic");
    assert.ok(calendar.registry === "kubernetes" || calendar.registry === "database");
    assert.equal(calendar.baseline.readAt, "2026-12-05");
    assert.ok(Number.isInteger(calendar.baseline.existingRules) && calendar.baseline.existingRules >= 0);
    assert.ok(calendar.tables.length > 0 && calendar.tables.every(({ url }) => new URL(url).protocol === "https:"));
  }
  assert.equal(exactScheduleDay("29-Feb-2028"), "2028-02-29");
  assert.equal(exactScheduleDay("29-Feb-2027"), undefined);
  assert.equal(exactScheduleDay("February 2027"), undefined);
  assert.equal(exactScheduleDay("2027-01-01*"), undefined);
});

test("normal single-registry importer path stamps pending review in both target registries", async () => {
  const calendars = await readCalendars();
  const recording = await readRecording("tests/importers/recordings/managed-aws.json");
  for (const registry of ["kubernetes", "database"] as const) {
    const drafts = await runImporter(managedImporter("aws", registry, calendars), replayContext(recording));
    assert.ok(drafts.rules.length > 0);
    assert.ok(
      drafts.rules.every((rule) => rule.ecosystem === registry && rule.provenance.reviewer === PENDING_REVIEWER),
    );
    assert.ok(drafts.rules.every((rule) => rule.sources.every((source) => source.accessedAt === "2026-12-05")));
  }
});

test("coverage compares frozen days and exact registry rules without a network request", async () => {
  const { readAt, results } = await replayManagedVendor("aws");
  const eks = results.find((result) => result.calendar.purl === "pkg:generic/amazon-eks")!;
  const registry = JSON.parse(await readFile("registry/kubernetes.json", "utf8"));
  const coverage = managedCoverage(eks, readAt, registry.rules);
  assert.equal(coverage.recordedRows, 6);
  assert.equal(coverage.datedRows, 6);
  assert.ok(coverage.existingRules >= 5);
  assert.ok(coverage.exactDatedRules >= 4);
  assert.equal(coverage.sources[0]?.readAt, "2026-12-05");
});

test("Terraform duplicates have 15 exact corresponding Kubernetes rule IDs", async () => {
  const [kubernetes, terraform] = await Promise.all(
    ["kubernetes", "terraform"].map(async (registry) =>
      JSON.parse(await readFile(`registry/${registry}.json`, "utf8")),
    ),
  );
  const matches = auditManagedDuplicates(kubernetes!.rules, terraform!.rules);
  assert.equal(matches.length, 15);
  assert.ok(matches.every(({ canonicalRule }) => canonicalRule !== null));
});
