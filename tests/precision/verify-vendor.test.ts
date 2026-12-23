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
