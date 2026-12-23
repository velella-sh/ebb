import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync } from "node:fs";
import { resolve, dirname } from "node:path";
import { verifyRegistry } from "../../tools/precision/verify-registry.js";
import type { RegistryV2Rule } from "../../src/registry.js";

test("independent readers never depend on importer code or drift locators", () => {
  const seen = new Set<string>();
  function visit(path: string) {
    if (seen.has(path)) return;
    seen.add(path);
    assert.doesNotMatch(path, /\/(importers|vendor-drift)\//);
    for (const [, dep] of readFileSync(path, "utf8").matchAll(/(?:from\s*|import\s*\(?\s*)["'](\.[^"']+\.js)["']/g))
      visit(resolve(dirname(path), dep!));
  }
  visit(resolve("dist/tools/precision/report.js"));
});
const fixtures = [
  [
    "npm-deprecated",
    "npm/demo",
    "npm/1.0.0",
    '{"name":"demo","versions":{"1.0.0":{"deprecated":"use other"},"2.0.0":{}}}',
    "other",
  ],
  ["php-2", "composer/a/demo", "composer/*", '{"package":{"name":"a/demo","abandoned":"a/other"}}', "a/other"],
  [
    "dotnet-2",
    "nuget/demo",
    "nuget/*",
    '{"items":[{"items":[{"catalogEntry":{"version":"1.0.0","deprecation":{"alternatePackage":{"id":"Other"}}}}]}]}',
    "other",
  ],
  ["pypi-status", "pypi/demo", "pypi/*", '<meta name="pypi:project-status" content="archived">'],
  ["pypi-inactive", "pypi/demo", "pypi/*", '{"info":{"classifiers":["Development Status :: 7 - Inactive"]}}'],
  ["go-2", "golang/demo", "golang/>=v1.0.0|<=v1.0.1", "module Demo\nretract (\n\t[v1.0.0, v1.0.1] // broken\n)"],
  ["go-2", "golang/demo", "golang/v1.0.0", "module demo\nretract v1.0.0"],
  ["go-2", "golang/demo", "golang/v3.9.0%2Bincompatible", "module demo\nretract v3.9.0+incompatible"],
  ["rust-2", "cargo/demo", "cargo/*", "demo unmaintained use other", "other"],
  ["java-2", "maven/a/demo", "maven/*", "<relocation><groupId>b</groupId></relocation>", "b:demo"],
] as const;
for (const [importer, purl, vers, body, replacement] of fixtures)
  test(importer, async () => {
    const url =
      importer === "go-2"
        ? "https://proxy.golang.org/demo/@v/v1.mod"
        : importer === "java-2"
          ? "https://repo1.maven.org/maven2/a/demo/1/demo-1.pom"
          : "https://api.osv.dev/v1/vulns/RUSTSEC-2024-0384";
    const rule = {
      purl: "pkg:" + purl,
      vers: "vers:" + vers,
      event: importer === "pypi-status" ? "end-of-life" : "deprecated",
      provenance: { importer },
      sources: [{ url }],
      replacement,
    } as RegistryV2Rule;
    const read = async (endpoint: string) => (endpoint.endsWith("maven-metadata.xml") ? "<version>1</version>" : body);
    assert.equal(await verifyRegistry(rule, read), "agree");
    assert.equal(await verifyRegistry({ ...rule, event: "removed" }, read), "disagree");
    if (replacement) assert.equal(await verifyRegistry({ ...rule, replacement: "unknown" }, read), "disagree");
    if (importer === "npm-deprecated")
      assert.equal(await verifyRegistry(rule, async () => body.replace("use other", "use changed")), "disagree");
  });

test("go-2 disagrees when the claimed range is wider than the retraction", async () => {
  const rule = {
    purl: "pkg:golang/demo",
    vers: "vers:golang/>=v1.0.0|<=v1.2.0",
    event: "deprecated",
    provenance: { importer: "go-2" },
    sources: [{ url: "https://proxy.golang.org/demo/@v/v1.mod" }],
  } as RegistryV2Rule;
  const read = async (url: string) =>
    url.endsWith("/list") ? "v1.0.0\nv1.1.0\nv1.2.0" : "module demo\nretract [v1.0.0, v1.0.1]";
  assert.equal(await verifyRegistry(rule, read), "disagree");
});

test("a no-longer-supported npm message confirms an end-of-life rule", async () => {
  const rule = {
    purl: "pkg:npm/demo",
    vers: "vers:npm/*",
    event: "end-of-life",
    provenance: { importer: "npm-deprecated" },
    sources: [{ url: "https://registry.npmjs.org/demo" }],
  } as RegistryV2Rule;
  const page = (message: string) => `{"name":"demo","versions":{"1.0.0":{"deprecated":"${message}"}}}`;
  assert.equal(await verifyRegistry(rule, async () => page("This package is no longer supported.")), "agree");
  assert.equal(await verifyRegistry(rule, async () => page("Use other instead.")), "disagree");
});

test("pypi-inactive reads a summary notice and a deprecation from one version onwards", async () => {
  const rule = {
    purl: "pkg:pypi/demo",
    vers: "vers:pypi/*",
    event: "deprecated",
    provenance: { importer: "pypi-inactive" },
    sources: [{ url: "https://pypi.org/pypi/demo/json" }],
  } as RegistryV2Rule;
  const read = (info: object) => async () => JSON.stringify({ info });
  assert.equal(await verifyRegistry(rule, read({ summary: "Deprecated: use other instead" })), "agree");
  assert.equal(await verifyRegistry(rule, read({ summary: "Finds deprecated calls" })), "unverified");
  const partial = read({ description: "Starting with v5.0.0, this package is deprecated." });
  assert.equal(await verifyRegistry({ ...rule, vers: "vers:pypi/>=5.0.0" }, partial), "agree");
  assert.equal(await verifyRegistry(rule, partial), "disagree");
});

test("dotnet-2 confirms an upgrade within one package only from the publisher's advice", async () => {
  const rule = {
    purl: "pkg:nuget/Demo",
    vers: "vers:nuget/<2.0.0",
    event: "deprecated",
    replacement: "Demo",
    replacements: [{ purl: "pkg:nuget/Demo", name: "Demo", kind: "upgrade", vers: "vers:nuget/2.0.0" }],
    provenance: { importer: "dotnet-2" },
    sources: [{ url: "https://api.nuget.org/v3/registration5-gz-semver2/demo/index.json" }],
  } as RegistryV2Rule;
  const read =
    (message: string, newer: object = {}) =>
    async () =>
      JSON.stringify({
        items: [
          {
            items: [
              { catalogEntry: { version: "1.0.0", deprecation: { message } } },
              { catalogEntry: { version: "2.0.0", ...newer } },
            ],
          },
        ],
      });
  assert.equal(await verifyRegistry(rule, read("Please upgrade to the latest version.")), "agree");
  assert.equal(await verifyRegistry(rule, read("Has a critical bug.")), "unverified");
  assert.equal(await verifyRegistry(rule, read("Update now.", { deprecation: {} })), "disagree");
  assert.equal(await verifyRegistry(rule, read("Update now.", { listed: false })), "disagree");
});
