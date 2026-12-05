import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { auditGenericPurls, readRepositoryReviews, remainingIdentities } from "../tools/purl-audit.js";

const row = (purl: string, ecosystem: string, url = "https://vendor.example.com/support") => ({
  purl,
  ecosystem,
  sources: [{ title: "Support", url }],
});

test("inventories each generic identity and counts the rules in each ecosystem", () => {
  const rules = [
    row("pkg:generic/amazon-eks", "terraform"),
    row("pkg:generic/amazon-eks", "kubernetes"),
    row("pkg:generic/amazon-eks", "terraform", "https://vendor.example.com/releases"),
    row("pkg:docker/library/ubuntu", "container"),
    row("pkg:generic/ubuntu", "container"),
  ];
  const images = [{ imagePurl: "pkg:docker/library/ubuntu", baseOs: { purl: "pkg:generic/ubuntu" } }];
  const report = auditGenericPurls(rules, images);
  assert.equal(report.distinctGenericPurls, 2);
  assert.equal(report.rulesWithGenericPurl, 4);
  assert.deepEqual(report.rows[0]?.ecosystems, [
    { ecosystem: "kubernetes", rules: 1 },
    { ecosystem: "terraform", rules: 2 },
  ]);
  assert.equal(report.rows[0]?.sources.length, 2);
  assert.equal(report.rows[0]?.class, "proposed-type");
  assert.equal(report.rows[0]?.candidate, null);
  assert.equal(report.rows[1]?.class, "no-confirmed-type");
  assert.equal(report.rows[1]?.candidate, null);
  assert.deepEqual(report.rows[1]?.imagePurls, ["pkg:docker/library/ubuntu"]);
  assert.deepEqual(report, auditGenericPurls([...rules].reverse(), images));
});

test("keeps a registered project candidate distinct from a feature or hosted runner selector", () => {
  const { rows } = auditGenericPurls([
    row("pkg:generic/nodejs", "nodejs"),
    row("pkg:generic/github-actions/set-output", "github-actions"),
    row("pkg:generic/azure-pipelines/windows-image", "ci-images"),
    row("pkg:generic/aws-unknown-tool", "terraform"),
  ]);
  const byPurl = new Map(rows.map((item) => [item.purl, item]));
  const node = byPurl.get("pkg:generic/nodejs");
  assert.equal(node?.class, "registered-type");
  assert.equal(node?.candidate, "pkg:github/nodejs/node");
  assert.match(node?.references[0] ?? "", /github-definition\.json$/u);
  assert.equal(byPurl.get("pkg:generic/github-actions/set-output")?.candidate, null);
  assert.equal(byPurl.get("pkg:generic/azure-pipelines/windows-image")?.class, "no-confirmed-type");
  assert.equal(byPurl.get("pkg:generic/aws-unknown-tool")?.class, "no-confirmed-type");
});

test("uses source reviews for candidates and counts only published registered aliases as reachable", () => {
  const reviews = readRepositoryReviews(process.cwd());
  assert.equal(reviews.length, 16);
  assert.equal(new Set(reviews.map(({ purl }) => purl)).size, reviews.length);
  const published = new Set(["pkg:generic/python"]);
  const report = auditGenericPurls(
    [
      row("pkg:generic/python", "python"),
      row("pkg:generic/postgresql", "database"),
      row("pkg:generic/helm", "kubernetes"),
      row("pkg:pypi/django", "python"),
      row("pkg:unregistered/thing", "npm"),
    ],
    [],
    reviews,
    published,
  );
  assert.equal(report.rows.find(({ purl }) => purl === "pkg:generic/python")?.candidate, "pkg:github/python/cpython");
  const rejected = report.rows.find(({ purl }) => purl === "pkg:generic/postgresql");
  assert.equal(rejected?.candidate, null);
  assert.match(rejected?.reason ?? "", /mirror/u);
  assert.deepEqual(report.classes["registered-type"], { identities: 2, rules: 2 });
  assert.deepEqual(report.reachability, { storedRegisteredRules: 1, aliasedRules: 1, reachableRules: 2, percent: 40 });
});

test("remaining identity inventory requires a reviewed reason for each row", () => {
  const report = auditGenericPurls([row("pkg:generic/amazon-eks", "kubernetes")]);
  assert.deepEqual(
    remainingIdentities(report.rows, new Set()).map(({ reasonClass }) => reasonClass),
    ["managed-service"],
  );
  const unknown = auditGenericPurls([row("pkg:generic/unreviewed-product", "kubernetes")]);
  assert.throws(() => remainingIdentities(unknown.rows, new Set()), /No remaining-identity reason/);
});

test("the published migration note and remaining inventory match the audit", () => {
  const audit = (option: string) =>
    execFileSync(process.execPath, ["dist/tools/purl-audit.js", option], { encoding: "utf8" });
  const heading = "## Rules eligible for migration\n\n";
  const migration = readFileSync("docs/MIGRATION-canonical-purls.md", "utf8");
  assert.equal(migration.slice(migration.indexOf(heading) + heading.length), audit("--migration-md"));
  assert.deepEqual(JSON.parse(readFileSync("metrics/purl/remaining.json", "utf8")), JSON.parse(audit("--remaining")));
});
