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
    "npm/%40types/demo",
    "npm/1.0.0",
    '{"name":"@types/demo","versions":{"1.0.0":{"deprecated":"This is a stub types definition. demo provides its own type definitions."}}}',
    "demo",
  ],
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
    if (importer === "npm-deprecated" && body.includes("use other"))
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

const claims = [
  {
    importer: "pypi-yanked",
    purl: "pypi/demo",
    vers: "pypi/1.0",
    event: "removed",
    url: "https://pypi.org/simple/demo/",
    body: '{"releases":{"1.0":[{"yanked":true}],"2.0":[{"yanked":false}]}}',
  },
  {
    importer: "rust-2",
    purl: "cargo/demo",
    vers: "cargo/1.0.0",
    event: "removed",
    url: "https://index.crates.io/de/mo/demo",
    body: '{"name":"demo","vers":"1.0.0","yanked":true}\n{"name":"demo","vers":"2.0.0","yanked":false}',
  },
  {
    importer: "hackage-deprecations",
    purl: "hackage/demo",
    vers: "intdot/*",
    event: "deprecated",
    url: "https://hackage.haskell.org/packages/deprecated.json",
    body: '[{"deprecated-package":"demo","in-favour-of":["other"]}]',
    replacement: "pkg:hackage/other",
  },
  {
    importer: "maven-relocations",
    purl: "maven/a/demo",
    vers: "maven/1",
    event: "deprecated",
    url: "https://repo1.maven.org/maven2/a/demo/1/demo-1.pom",
    body: "<version>1</version><relocation><groupId>b</groupId></relocation>",
    replacement: "b:demo",
  },
  {
    importer: "dotnet-1",
    purl: "generic/dotnet",
    vers: "semver/>=3.1.0|<3.2.0",
    event: "end-of-support",
    url: "https://example.com/releases-index.json",
    body: '{"releases-index":[{"channel-version":"3.1","eol-date":"2022-12-13"},{"channel-version":"10.0","release-type":"lts","support-phase":"active"}]}',
    replacement: ".NET 10 (LTS), or newer",
  },
] as const;
for (const claim of claims)
  test(claim.importer + " reads the published record", async () => {
    const { importer, purl, vers, event, url, body } = claim;
    const replacement = "replacement" in claim ? claim.replacement : undefined;
    const rule = {
      purl: "pkg:" + purl,
      vers: "vers:" + vers,
      event,
      deadline: "2022-12-13",
      provenance: { importer },
      sources: [{ url }],
      replacement,
    } as RegistryV2Rule;
    assert.equal(await verifyRegistry(rule, async () => body), "agree");
    const changed = body
      .replace('"yanked":true', '"yanked":false')
      .replace('"deprecated-package":"demo"', '"deprecated-package":"x"');
    const other = changed.replace("<groupId>b<", "<groupId>c<").replace("2022-12-13", "2023-01-01");
    assert.equal(await verifyRegistry(rule, async () => other), "disagree");
  });

test("npm successors need a whole word that names a package", async () => {
  const rule = {
    purl: "pkg:npm/demo",
    vers: "vers:npm/*",
    event: "deprecated",
    replacement: "curated advice",
    provenance: { importer: "npm-deprecated" },
    sources: [{ url: "https://registry.npmjs.org/demo" }],
  } as RegistryV2Rule;
  for (const message of ["deprecated because it extends request", "Do not use it", "Use your platform"])
    assert.equal(
      await verifyRegistry(rule, async () => `{"name":"demo","versions":{"1.0.0":{"deprecated":"${message}"}}}`),
      "unverified",
    );
});

test("go-2 reads successors the way publishers write them", async () => {
  const check = (replacement: string | undefined, notice: string, next = "") =>
    verifyRegistry(
      {
        purl: "pkg:golang/example.com/old",
        vers: "vers:golang/*",
        event: "deprecated",
        replacement,
        provenance: { importer: "go-2" },
        sources: [{ url: "https://proxy.golang.org/example.com/old/@v/v1.0.0.mod" }],
      } as RegistryV2Rule,
      async (url) => {
        if (url.endsWith("/@latest")) return '{"Version":"v1.1.0"}';
        return url.includes("/old/") ? "// Deprecated: " + notice + "\nmodule example.com/old\n" : next;
      },
    );
  const moved = "// Deprecated: use example.com/newest instead.\n";
  assert.equal(await check("example.com/new", "example.com/old is over. Use example.com/new."), "agree");
  assert.equal(await check("example.com/a/new-v2", "Use new-v2."), "agree");
  assert.equal(await check("example.com/sdk", "use example.com/sdk/to instead."), "agree");
  assert.equal(await check("example.com/sdk", "use example.com/sdk/v2 instead."), "disagree");
  assert.equal(await check("example.com/newest", "use https://pkg.go.dev/example.com/newest"), "agree");
  assert.equal(await check("example.com/newest", "use example.com/middle instead.", moved), "agree");
  assert.equal(
    await check("example.com/newest", "use example.com/middle instead.", "module example.com/newest\n"),
    "agree",
  );
  assert.equal(await check("example.com/other", "use example.com/middle instead.", moved), "disagree");
  assert.equal(await check("example.com/new", "no longer supported."), "unverified");
  assert.equal(await check("example.com/new", "moved to https://git.example.org/new."), "unverified");
  assert.equal(await check(undefined, "use example.com/new instead."), "disagree");
});

test("php-2 takes a successor only from a package name in the notice", async () => {
  const check = (abandoned: unknown, replacement?: string) =>
    verifyRegistry(
      {
        purl: "pkg:composer/a/demo",
        vers: "vers:composer/*",
        event: "deprecated",
        replacement,
        provenance: { importer: "php-2" },
        sources: [{ url: "https://packagist.org/packages/a/demo" }],
      } as RegistryV2Rule,
      async () => JSON.stringify({ package: { name: "a/demo", abandoned } }),
    );
  assert.equal(await check("Reintegrated into a/other", "a/other"), "agree");
  assert.equal(await check("a/demo"), "agree");
  assert.equal(await check("a/one or a/two", "a/one or a/two"), "agree");
  assert.equal(await check(true, "a/other"), "unverified");
  assert.equal(await check("the String component", "a/other"), "unverified");
  assert.equal(await check(undefined), "disagree");
});

test("dotnet-2 ignores unlisted versions that carry no notice", async () => {
  const rule = {
    purl: "pkg:nuget/demo",
    vers: "vers:nuget/>=1.0.0|<=2.0.0",
    event: "deprecated",
    provenance: { importer: "dotnet-2" },
    sources: [{ url: "https://api.nuget.org/v3/registration5-gz-semver2/demo/index.json" }],
  } as RegistryV2Rule;
  const page = (listed: boolean) =>
    JSON.stringify({
      items: [
        {
          items: [
            { catalogEntry: { version: "1.0.0", deprecation: {} } },
            { catalogEntry: { version: "2.0.0", listed } },
          ],
        },
      ],
    });
  assert.equal(await verifyRegistry(rule, async () => page(false)), "agree");
  assert.equal(await verifyRegistry(rule, async () => page(true)), "disagree");
});

test("dotnet-2 follows a package that was renamed after an upgrade notice", async () => {
  const rule = {
    purl: "pkg:nuget/demo.dll",
    vers: "vers:nuget/1.0.0",
    event: "deprecated",
    replacement: "Demo",
    provenance: { importer: "dotnet-2" },
    sources: [{ url: "https://api.nuget.org/v3/registration5-gz-semver2/demo.dll/index.json" }],
  } as RegistryV2Rule;
  const page = (later: string) => {
    const entry = (version: string, id: string) => ({
      catalogEntry: { version, deprecation: { alternatePackage: { id } } },
    });
    return async () => JSON.stringify({ items: [{ items: [entry("1.0.0", "demo.dll"), entry("2.0.0", later)] }] });
  };
  assert.equal(await verifyRegistry(rule, page("Demo")), "agree");
  assert.equal(await verifyRegistry(rule, page("demo.dll")), "disagree");
});

test("a contributed rule that rests on a document is not judged by the registry flag", async () => {
  const rule = {
    purl: "pkg:nuget/EntityFramework",
    provenance: { importer: "contrib" },
    sources: [{ url: "https://raw.githubusercontent.com/dotnet/EntityFramework.Docs/live/support.md" }],
  } as unknown as Parameters<typeof verifyRegistry>[0];
  assert.equal(await verifyRegistry(rule, async () => assert.fail("no registry read")), undefined);
});

test("an npm successor written as prose or in a linked README is confirmed only when every message states it", async () => {
  const rule = (replacement: string) =>
    ({
      purl: "pkg:npm/old",
      vers: "vers:npm/*",
      event: "deprecated",
      replacement,
      sources: [{ url: "https://www.npmjs.com/package/old" }],
      provenance: { importer: "npm-deprecated" },
    }) as unknown as Parameters<typeof verifyRegistry>[0];
  const ask = (replacement: string, ...messages: string[]) =>
    verifyRegistry(rule(replacement), async (url) =>
      url.endsWith("readme.md")
        ? "Deprecated\n==========\n\nTo resolve URLs, use [URL](https://example.test).\n\nOverview\n========\n"
        : JSON.stringify({
            name: "old",
            versions: Object.fromEntries(messages.map((deprecated, i) => [`1.0.${i}`, { deprecated }])),
          }),
    );
  assert.equal(await ask("Native atob()", "Use your platform's native atob() instead"), "agree");
  assert.equal(await ask("@hapi/boom", "This module is now available at @hapi/boom."), "agree");
  assert.equal(await ask("URL", "https://github.com/o/r#deprecated"), "agree");
  assert.equal(await ask("@hapi/boom", "Now available at @hapi/boom.", "Please upgrade."), "unverified");
  assert.equal(await ask("convert-source-map", "https://github.com/o/r#deprecated"), "unverified");
});

const claim = (importer: string, rest: object) => ({ provenance: { importer }, ...rest }) as unknown as RegistryV2Rule;

test("dart-1 reads the discontinued flag and its successor", async () => {
  const rule = claim("dart-1", {
    purl: "pkg:pub/demo",
    vers: "vers:semver/*",
    event: "deprecated",
    sources: [{ url: "https://pub.dev/packages/demo" }],
  });
  const page = (body: object) => async () => JSON.stringify({ name: "demo", ...body });
  assert.equal(await verifyRegistry(rule, page({ isDiscontinued: true })), "agree");
  assert.equal(await verifyRegistry(rule, page({ isDiscontinued: true, replacedBy: "other" })), "disagree");
  assert.equal(await verifyRegistry(rule, page({})), "disagree");
});

test("osv confirms only advisories that still name no fix", async () => {
  const rule = claim("osv", {
    purl: "pkg:npm/demo",
    vers: "vers:npm/*",
    event: "deprecated",
    sources: [{ url: "https://osv.dev/vulnerability/GHSA-a-b-c" }],
  });
  const advisory =
    (event: object, rest = {}) =>
    async () =>
      JSON.stringify({ affected: [{ package: { name: "demo" }, ranges: [{ events: [event] }] }], ...rest });
  assert.equal(await verifyRegistry(rule, advisory({ introduced: "0" })), "agree");
  assert.equal(await verifyRegistry(rule, advisory({ fixed: "1.0.0" })), "disagree");
  assert.equal(await verifyRegistry(rule, advisory({ introduced: "0" }, { withdrawn: "2026-01-01" })), "disagree");
  assert.equal(await verifyRegistry(rule, async () => "{}"), "unverified");
});

test("rust-1 dates a line by the next stable release", async () => {
  const rule = claim("rust-1", {
    purl: "pkg:github/rust-lang/rust",
    vers: "vers:semver/>=1.99.0|<1.100.0",
    event: "end-of-support",
    deadline: "2026-11-12",
    sources: [{ url: "https://www.rust-lang.org/policies/security" }],
  });
  const read = (date: string) => async (url: string) =>
    url.endsWith(".md")
      ? `Version 1.100.0 (${date})\n======\n`
      : "The Rust project only provides support and security updates for the most recent stable release and more.";
  assert.equal(await verifyRegistry(rule, read("2026-11-12")), "agree");
  assert.equal(await verifyRegistry(rule, read("2026-11-13")), "disagree");
  assert.equal(await verifyRegistry(rule, async () => "no policy"), "unverified");
});
