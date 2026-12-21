import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { gunzipSync } from "node:zlib";
import type { RegistryV2 } from "../../src/registry.js";
import { platformDrafts, platforms } from "../../tools/importers/platform-sunsets.js";
import { vendorFeedClaim } from "../../tools/rule-checks/machine/vendor-feed.js";

test("platform evidence binds the package, exact selector, deadline and successor", () => {
  const registry: RegistryV2 = JSON.parse(readFileSync("registry/infrastructure.json", "utf8"));
  const rule = registry.rules.find((r) => r.id === "infrastructure.google-ad-manager-soap.v202602")!;
  const url = rule.sources[0]!.archiveUrl!;
  const sha256 = url.slice(-64);
  const body = gunzipSync(readFileSync("tools/rule-checks/captures/" + sha256 + ".gz")).toString();
  const at = rule.sources[0]!.archivedAt!;
  const captures = new Map([[url, { url, sha256, at, body }]]);
  assert.ok(vendorFeedClaim(rule, captures));
  for (const change of [
    { deadline: "2026-11-30" },
    { vers: "vers:lexicographic/v202605" },
    { purl: "pkg:generic/google-ad-manager-api" },
    { replacement: "Other API" },
    { replacements: [] },
  ]) {
    assert.equal(vendorFeedClaim({ ...rule, ...change }, captures), undefined);
  }
  const feed = platforms["platform-ad-manager"]!;
  const row = "v202602 November 30, 2026 March 1, 2027";
  const schedule =
    "To migrate to the Ad Manager API , see the Ad Manager API migration guide Ad Manager SOAP API deprecation and sunset schedule: API version Deprecation Sunset ";
  for (const text of [row + " " + row, row.replace("March 1,", "March"), row.replace("March", "February 30,"), ""]) {
    assert.deepEqual(platformDrafts(feed, schedule + text, at).rules, []);
  }
  assert.equal(platformDrafts(feed, schedule + row, at).rules[0]?.deadline, "2027-03-01");
});
