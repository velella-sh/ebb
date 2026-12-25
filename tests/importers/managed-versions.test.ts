import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFile } from "node:fs/promises";
import { test } from "node:test";
import { REGISTRY_V2_SCHEMA_VERSION, registryV2Issues, type RegistryV2Rule } from "../../src/registry.js";
import { parsePurl } from "../../src/purl.js";
import { check, rulesFor } from "../../src/index.js";
import { lookupProduct } from "../../src/lookup.js";
import { fromLookupProduct } from "../../src/result-compat.js";
import { importers } from "../../tools/importers/index.js";
import { auditManagedDuplicates, managedCoverage, replayManagedVendor } from "../../tools/coverage/managed-versions.js";
import { exactScheduleDay, readCalendars, readManagedSchedules } from "../../tools/importers/managed-calendars.js";
import { httpTransport, liveContext } from "../../tools/importers/kit/http.js";
import { draftManagedRules, managedImporter } from "../../tools/importers/managed-draft.js";
import { readRecording, replayContext } from "../../tools/importers/recording.js";
import { runImporter } from "../../tools/importers/run.js";
import { DRAFT_REVIEWER } from "../../tools/importers/types.js";

test("the managed coverage CLI reproduces the published calendars from recorded evidence", async () => {
  const report = execFileSync(process.execPath, ["dist/tools/coverage/managed-versions.js"], { encoding: "utf8" });
  assert.equal(report, await readFile("metrics/coverage/managed-versions.json", "utf8"));
});

for (const vendor of ["aws", "google", "azure"] as const) {
  test(`${vendor}: recorded official schedules preserve distinct support phases and evidence`, async () => {
    const { readAt, results } = await replayManagedVendor(vendor);
    assert.equal(readAt, "2026-12-05");
    assert.equal(results.length, { aws: 15, google: 4, azure: 3 }[vendor]);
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
    const urls = new Set(
      calendars.filter((calendar) => calendar.vendor === vendor).flatMap(({ tables }) => tables.map(({ url }) => url)),
    );
    const recording = await readRecording(`tests/importers/recordings/managed-${vendor}.json`);
    const context = replayContext(recording);
    for (const changedUrl of urls)
      await assert.rejects(
        readManagedSchedules(
          vendor,
          {
            now: new Date("2026-12-05T00:00:00Z"),
            async fetchText(url, options) {
              return url === changedUrl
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

test("live reads ask for English, because a translated calendar fails the structure check", async () => {
  const calendars = (await readCalendars()).filter(({ purl }) => purl === "pkg:generic/google-gke");
  const english = replayContext(await readRecording("tests/importers/recordings/managed-google.json"));
  const translated = await readFile("tests/fixtures/google-gke-release-schedule.zh-cn.html", "utf8");
  await assert.rejects(
    readManagedSchedules("google", { now: english.now, fetchText: async () => translated }, calendars),
    /expected calendar table or product rows missing/,
  );
  // Google answers the Node default (`*`) with a translation for some requests.
  const transport = httpTransport({
    request: async (url, init) =>
      new Response(
        new Headers(init?.headers).get("accept-language") === "en"
          ? await english.fetchText(String(url), { accept: "text/html" })
          : translated,
      ),
  });
  const [gke] = await readManagedSchedules(
    "google",
    liveContext(english.now, undefined, undefined, transport),
    calendars,
  );
  assert.ok(gke!.rows.some(({ version }) => version === "1.31"));
});

test("Cloud SQL calendar rows can omit their closing tags", async () => {
  const calendars = await readCalendars();
  const context = replayContext(await readRecording("tests/importers/recordings/managed-google.json"));
  const expected = await readManagedSchedules("google", context, calendars);
  const actual = await readManagedSchedules(
    "google",
    {
      ...context,
      async fetchText(url, options) {
        const html = await context.fetchText(url, options);
        return url.endsWith("/sql/docs/db-versions") ? html.replaceAll("</tr>", "") : html;
      },
    },
    calendars,
  );
  assert.deepEqual(actual, expected);
});

test("calendar inventory has one canonical PURL and one target registry per product", async () => {
  const calendars = await readCalendars();
  assert.equal(calendars.length, 23);
  assert.equal(new Set(calendars.map((calendar) => calendar.purl)).size, 23);
  for (const calendar of calendars) {
    assert.equal(parsePurl(calendar.purl).type, "generic");
    assert.ok(calendar.registry === "kubernetes" || calendar.registry === "database");
    assert.ok(["2026-12-05", "2026-12-20"].includes(calendar.baseline.readAt));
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
    assert.ok(drafts.rules.every((rule) => rule.ecosystem === registry && rule.provenance.reviewer === DRAFT_REVIEWER));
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

test("Managed Kubernetes identities are stored once and historical queries match via aliases", async () => {
  const [kubernetes, terraform] = await Promise.all(
    ["kubernetes", "terraform"].map(async (registry) =>
      JSON.parse(await readFile(`registry/${registry}.json`, "utf8")),
    ),
  );
  const matches = auditManagedDuplicates(kubernetes!.rules, terraform!.rules);
  assert.deepEqual(matches, []);
  for (const [legacy, canonical, version] of [
    ["pkg:generic/google-kubernetes-engine", "pkg:generic/google-gke", "1.30.0"],
    ["pkg:generic/azure-kubernetes-service", "pkg:generic/azure-aks", "1.29.0"],
  ] as const) {
    assert.ok(rulesFor(canonical).length > 0);
    assert.deepEqual(rulesFor(legacy), rulesFor(canonical));
    const direct = check(canonical, version, "2026-12-05");
    const { matches } = check(legacy, version, "2026-12-05");
    assert.ok(matches.length > 0);
    assert.deepEqual(
      matches,
      direct.matches.map((match) => ({ ...match, matchedVia: "alias" })),
    );
    assert.deepEqual(check(legacy, "1.90.0", "2026-12-05").matches, []);
    const legacyName = parsePurl(legacy).name.replaceAll("-", " ");
    const legacyResult = await lookupProduct(legacyName, version);
    assert.equal(legacyResult.product.purl, canonical);
    assert.deepEqual(check(legacyName, version, "2026-12-05"), direct);
    assert.deepEqual(fromLookupProduct(legacyResult, "2026-12-05"), direct);
  }
});

test("registered importers replay every provider in both target registries", async () => {
  for (const vendor of ["aws", "google", "azure"] as const) {
    const { results } = await replayManagedVendor(vendor);
    const context = replayContext(await readRecording(`tests/importers/recordings/managed-${vendor}.json`));
    for (const registry of ["kubernetes", "database"] as const) {
      const importer = importers.find(({ id }) => id === `managed-${vendor}-${registry}`)!;
      assert.ok(importer && !("format" in importer));
      const draft = await runImporter(importer, context);
      const expected = draftManagedRules(
        results.filter(({ calendar }) => calendar.registry === registry),
        context.now,
      );
      assert.deepEqual(
        draft.rules.map(({ id }) => id),
        expected.rules.map(({ id }) => id).sort((a, b) => a.localeCompare(b)),
      );
      assert.ok(
        draft.rules.every(
          ({ provenance, confidence }) => provenance.reviewer === DRAFT_REVIEWER && confidence === "likely",
        ),
      );
    }
  }
});

test("verified archived sample stays pending and preserves the exact event dates", async () => {
  const samples = JSON.parse(
    await readFile("tests/fixtures/importer-reviews/managed-versions-archive-sample.json", "utf8"),
  ) as {
    row: string;
    standard: string;
    extended: string;
    rule: RegistryV2Rule;
  }[];
  assert.deepEqual(
    samples.map(({ rule }) => rule.deadline),
    ["2026-11-26", "2025-09-30", "2029-02-28", "2027-11-13"],
  );
  for (const { row, standard, extended, rule } of samples) {
    assert.ok(row);
    assert.equal(rule.deadline, rule.event === "end-of-extended-support" ? extended : standard);
    assert.equal(rule.provenance.reviewer, DRAFT_REVIEWER);
    assert.equal(rule.confidence, "likely");
    assert.ok(
      rule.sources.every(
        ({ archiveUrl, archivedAt }) => archiveUrl?.startsWith("https://web.archive.org/web/") && archivedAt,
      ),
    );
    assert.deepEqual(
      registryV2Issues({ schemaVersion: REGISTRY_V2_SCHEMA_VERSION, ecosystem: rule.ecosystem, rules: [rule] }),
      [],
    );
  }
});

test("managed calendars preserve engine scope, exact builds and undated lines", async () => {
  const { results } = await replayManagedVendor("heroku");
  const drafts = draftManagedRules(results, new Date("2026-12-20"));
  assert.deepEqual(
    drafts.rules.map((rule) => rule.deadline),
    ["2024-10-29", "2025-11-28", "2027-02-28"],
  );
  for (const [product, version] of [
    ["aws-neptune", "1.4.6.4"],
    ["aws-msk", "2.8.2"],
    ["aws-mq/rabbitmq", "5.18"],
    ["aws-opensearch/opensearch", "2.10"],
    ["aws-glue/spark", "3.0"],
    ["heroku-postgres", "16"],
  ] as const)
    assert.deepEqual(check("pkg:generic/" + product, version, "2026-12-20").matches, [], product);
});
