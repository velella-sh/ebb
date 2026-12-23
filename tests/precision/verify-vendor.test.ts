import assert from "node:assert/strict";
import { test } from "node:test";
import { inspect, verifyVendor } from "../../tools/precision/verify-vendor.js";
import type { RegistryV2Rule } from "../../src/registry.js";
for (const [name, vers, line, heading] of [
  ["nodejs", ">=20.0.0|<21.0.0", "v20.x", "End of Life"],
  ["postgresql", ">=14.0.0|<15.0.0", "14", "Final Release"],
  ["ubuntu", ">=24.4.0|<24.5.0", "Ubuntu 24.04 LTS", "End of standard support"],
  ["nodejs14.x", "*", "nodejs14.x", "Deprecation date"],
] as const)
  test(name, async () => {
    const rule = {
      purl: "pkg:generic/" + name,
      vers: "vers:semver/" + vers,
      event: "end-of-life",
      deadline: "2026-01-01",
      sources: [{ url: "https://example.org" }],
      provenance: { reviewedAt: "2026-01-01" },
    } as RegistryV2Rule;
    const page =
      "<table><tr><th>Line<th>" +
      heading +
      "<th>Other<tr><td><strong>" +
      line +
      "</strong><td>January 1, 2026<td>2026-01-01</table>";
    assert.equal(inspect(rule, page), "agree");
    assert.equal(inspect(rule, page.replace("January 1", "January 2")), "disagree");
    assert.equal(await verifyVendor(rule, new Map([["https://example.org", "no table"]]), async () => page), "agree");
  });

import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { registryRules } from "../../tools/rules/rule-cases.js";

test("recorded vendor documents expose the expected line and deadline", async () => {
  const rules = await registryRules(".");
  const { captures } = JSON.parse(readFileSync("tools/rule-checks/evidence.json", "utf8")) as {
    captures: { url: string; sha256: string; body?: string }[];
  };
  for (const importer of ["nodejs-schedule", "database-1", "distro-ubuntu", "serverless-1"]) {
    const rule = rules.find((r) => r.provenance.importer === importer)!;
    const source = rule.sources[importer === "serverless-1" ? 1 : 0]!;
    const capture = captures.find((c) => c.url === source.archiveUrl) ?? captures.find((c) => c.url === source.url)!;
    const body =
      capture.body ?? gunzipSync(readFileSync("tools/rule-checks/captures/" + capture.sha256 + ".gz")).toString();
    assert.equal(inspect(rule, body), "agree", importer);
    assert.equal(inspect({ ...rule, deadline: "2000-01-01" }, body), "disagree", importer);
  }
});

test("a managed service date wins over the community column on the same table", () => {
  const rule = {
    purl: "pkg:generic/aws-rds/postgres",
    vers: "vers:intdot/>=18|<19",
    event: "scheduled-end-of-life",
    deadline: "2031-02-28",
    provenance: {},
  } as RegistryV2Rule;
  const page =
    "<table><tr><th>Version<th>Community end of life date<th>RDS end of standard support date" +
    "<tr><td>PostgreSQL 18<td>November 2030<td>28 February 2031</table>";
  assert.equal(inspect(rule, page), "agree");
});

test("a spanning header keeps the date column aligned with its data rows", () => {
  const rule = {
    purl: "pkg:generic/google-gke",
    vers: "vers:semver/>=1.31.0|<1.32.0",
    event: "end-of-support",
    deadline: "2026-01-16",
    provenance: {},
  } as RegistryV2Rule;
  const page =
    "<table><tr><th>Version<th colspan=2>Rapid<th>End of standard support" +
    "<tr><td>1.31<td>2024-08-20<td>2024-09-17<td>2026-01-16</table>";
  assert.equal(inspect(rule, page), "agree");
});

const aws = (purl: string, vers: string, event: string, deadline: string) =>
  ({ purl, vers: "vers:intdot/" + vers, event, deadline, provenance: {} }) as RegistryV2Rule;

test("an exact version matches only its own row", () => {
  const rule = aws("pkg:generic/aws-aurora/postgresql", "12.9", "end-of-support", "2025-02-28");
  const page =
    "<table><tr><th>Version<th>Aurora end of standard support date" +
    "<tr><td>12.90<td>1 January 2030<tr><td>12.9* (LTS)<td>28 February 2025</table>";
  assert.equal(inspect(rule, page), "agree");
  assert.equal(inspect({ ...rule, vers: "vers:intdot/12.8" }, page), "unverified");
});

test("a version span reads the updated extended support date of its own product", () => {
  const rule = aws("pkg:generic/aws-opensearch/opensearch", ">=1.0|<1.3", "end-of-extended-support", "2027-11-07");
  const page =
    "<table><tr><th>Software Version<th>Original End of Extended Support<th>Updated End of Extended Support" +
    "<tr><td>Elasticsearch versions 1.0 to 1.2<td>May 1, 2020<td>May 1, 2021" +
    "<tr><td>OpenSearch versions 1.0 to 1.2<td>November 7, 2026<td>November 7, 2027</table>";
  assert.equal(inspect(rule, page), "agree");
  assert.equal(inspect({ ...rule, vers: "vers:intdot/>=1.0|<1.4" }, page), "unverified");
});

test("a Glue row is selected by job type and version", () => {
  const rule = aws("pkg:generic/aws-glue/spark", ">=2.0|<2.1", "end-of-life", "2026-04-01");
  const page =
    "<table><tr><th>Type<th>Glue version<th>End of support<th>End of life" +
    "<tr><td>Ray<td>Glue version 2.0<td>1/1/2024<td>5/1/2026" +
    "<tr><td>Spark<td>Glue version 2.0 (Spark 2.4)<td>1/31/2024<td>4/1/2026</table>";
  assert.equal(inspect(rule, page), "agree");
});

test("a minor line keeps its zero", () => {
  const rule = aws("pkg:generic/aws-aurora/mysql", ">=8.0|<8.1", "scheduled-end-of-life", "2028-04-30");
  const page =
    "<table><tr><th>Version<th>Aurora end of standard support date<tr><td>MySQL 8.0<td>30 April 2028</table>";
  assert.equal(inspect(rule, page), "agree");
});
