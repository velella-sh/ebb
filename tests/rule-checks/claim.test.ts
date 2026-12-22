import assert from "node:assert/strict";
import { at, capture } from "../fixtures/source-page.js";
import { test } from "node:test";
import type { RegistryV2Rule } from "../../src/registry.js";
import {
  matchingClaimReferences,
  recordedClaimPointers,
  recordsClaim,
  registryClaim,
  ruleKind,
  type Capture,
  type ClaimReference,
} from "../../tools/rule-checks/machine/claim.js";

function rule(purl: string, vers: string, urls: string[], event: RegistryV2Rule["event"] = "deprecated") {
  return {
    id: "fixture.rule",
    ecosystem: "fixture",
    purl,
    vers,
    event,
    title: "Fixture",
    summary: "Fixture rule.",
    severity: "low",
    sources: urls.map((url) => ({ title: url, url, accessedAt: at })),
    provenance: { observedAt: at, reviewedAt: at, reviewer: "fixture", method: "manual" },
  } as RegistryV2Rule;
}

const captures = (...items: Capture[]) => new Map(items.map((item) => [item.url, item]));
const refer = (item: Capture, ...pointers: string[]): ClaimReference[] =>
  pointers.map((pointer) => ({ url: item.url, sha256: item.sha256, pointer }));

const npmUrl = "https://registry.npmjs.org/ex";
const npmBody = JSON.stringify({
  name: "ex",
  versions: { "1.0.0": { deprecated: "old" }, "1.1.0": { deprecated: "old" }, "1.2.0": {}, "2.0.0": {} },
});

test("an npm range is covered only when every published version it contains is flagged", () => {
  const page = capture(npmUrl, npmBody);
  const all = captures(page);
  const flagged = refer(page, "/versions/1.0.0/deprecated", "/versions/1.1.0/deprecated");
  const covered = rule("pkg:npm/ex", "vers:npm/>=1.0.0|<1.2.0", [npmUrl]);
  const claim = registryClaim(covered, flagged, all);
  assert.equal(claim.reason, undefined);
  assert.equal(claim.packageWide, false);
  assert.equal(claim.location, `${npmUrl}#/versions/1.0.0/deprecated, ${npmUrl}#/versions/1.1.0/deprecated`);

  const partial = registryClaim(covered, flagged.slice(0, 1), all);
  assert.match(partial.reason ?? "", /do not cover the claimed VERS range/);
  const wider = rule("pkg:npm/ex", "vers:npm/>=1.0.0|<2.0.0", [npmUrl]);
  assert.match(registryClaim(wider, flagged, all).reason ?? "", /do not cover/);
  const unpublished = rule("pkg:npm/ex", "vers:npm/>=1.0.0|<1.5.0", [npmUrl]);
  assert.match(registryClaim(unpublished, flagged, all).reason ?? "", /do not cover/);

  const noVersions = capture(npmUrl, JSON.stringify({ name: "ex", versions: [] }));
  assert.match(
    registryClaim(covered, refer(noVersions, "/versions/1.0.0/deprecated"), captures(noVersions)).reason ?? "",
    /./,
  );
  const exact = rule("pkg:npm/ex", "vers:npm/1.0.0", [npmUrl]);
  assert.equal(registryClaim(exact, flagged.slice(0, 1), all).reason, undefined);
});

test("registry claim references are rejected when they are missing, stale or malformed", () => {
  const page = capture(npmUrl, npmBody);
  const exact = rule("pkg:npm/ex", "vers:npm/1.0.0", [npmUrl]);
  assert.match(registryClaim(exact, [], captures(page)).reason ?? "", /No recorded registry flag pointer/);
  const stale = [{ url: npmUrl, sha256: "0".repeat(64), pointer: "/versions/1.0.0/deprecated" }];
  assert.match(registryClaim(exact, stale, captures(page)).reason ?? "", /Missing or mismatched response SHA-256/);
  assert.match(registryClaim(exact, refer(page, "versions"), captures(page)).reason ?? "", /Invalid JSON pointer/);
  assert.match(
    registryClaim(exact, refer(page, "/versions/1.2.0/deprecated"), captures(page)).reason ?? "",
    /does not support the claim/,
  );
  const broken = capture(npmUrl, "{not json");
  assert.match(
    registryClaim(exact, refer(broken, "/versions/1.0.0/deprecated"), captures(broken)).reason ?? "",
    /Malformed registry response/,
  );
  const badRange = rule("pkg:npm/ex", "vers:npm/>=banana", [npmUrl]);
  assert.match(
    registryClaim(badRange, refer(page, "/versions/1.0.0/deprecated"), captures(page)).reason ?? "",
    /Malformed registry response/,
  );
});

test("NuGet deprecations are matched per version against the registration index", () => {
  const url = "https://api.nuget.org/v3/registration5-gz-semver2/example/index.json";
  const entry = (version: string, deprecated: boolean) => ({
    catalogEntry: {
      id: "Example",
      version,
      ...(deprecated ? { deprecation: { reasons: ["Legacy"] } } : {}),
    },
  });
  const index = capture(
    url,
    JSON.stringify({ items: [{ items: [entry("1.0.0", true), entry("1.1.0", true), entry("2.0.0", false)] }] }),
  );
  const candidate = rule("pkg:nuget/Example", "vers:nuget/>=1.0.0|<2.0.0", [url]);
  const pointers = ["/items/0/items/0/catalogEntry/deprecation", "/items/0/items/1/catalogEntry/deprecation"];
  assert.equal(registryClaim(candidate, refer(index, ...pointers), captures(index)).reason, undefined);
  assert.match(registryClaim(candidate, refer(index, pointers[0]!), captures(index)).reason ?? "", /do not cover/);
  assert.match(
    registryClaim(candidate, refer(index, "/items/0/items/2/catalogEntry/deprecation"), captures(index)).reason ?? "",
    /does not support/,
  );
  const other = rule("pkg:nuget/Other", "vers:nuget/1.0.0", [url]);
  assert.match(registryClaim(other, refer(index, pointers[0]!), captures(index)).reason ?? "", /./);

  assert.equal(recordsClaim(candidate, url), true);
  assert.equal(recordsClaim(candidate, url.replace("index.json", "page/1.0.0/2.0.0.json")), true);
  assert.equal(recordsClaim(candidate, "https://example.com/other"), false);
  assert.equal(recordsClaim(rule("pkg:nuget/Example", "vers:nuget/1.0.0", ["https://example.com/x"]), url), false);
});

test("Maven relocations bind a POM and the artifact metadata to the claimed versions", () => {
  const pom = (version: string) => `https://repo1.maven.org/maven2/com/example/old/${version}/old-${version}.pom`;
  const metadata = "https://repo1.maven.org/maven2/com/example/old/maven-metadata.xml";
  const relocated = (version: string) =>
    capture(
      pom(version),
      "<project><distributionManagement><relocation><groupId>com.example</groupId><artifactId>new</artifactId>" +
        "</relocation></distributionManagement></project>",
    );
  const inventory = capture(
    metadata,
    "<metadata><groupId>com.example</groupId><artifactId>old</artifactId><versioning><release>2.0</release><versions>" +
      "<version>1.0</version><version>1.1</version><version>2.0</version></versions></versioning></metadata>",
  );
  const one = relocated("1.0");
  const two = relocated("1.1");
  const all = captures(one, two, inventory);
  const pointer = "/project/distributionManagement/relocation";
  const candidate = rule("pkg:maven/com.example/old", "vers:maven/>=1.0|<2.0", [pom("1.0"), pom("1.1")]);
  const references = [...refer(one, pointer), ...refer(two, pointer)];
  const claim = registryClaim(candidate, references, all);
  assert.equal(claim.reason, undefined);
  assert.equal(claim.packageWide, false);
  assert.match(registryClaim(candidate, references.slice(0, 1), all).reason ?? "", /do not cover/);
  assert.match(registryClaim(candidate, references, captures(one, two)).reason ?? "", /do not cover/);
  const unrelated = capture(metadata, "<metadata><groupId>other</groupId><artifactId>old</artifactId></metadata>");
  assert.match(registryClaim(candidate, references, captures(one, two, unrelated)).reason ?? "", /Malformed/);

  assert.equal(recordsClaim(candidate, metadata), true);
  assert.equal(recordsClaim(candidate, pom("1.0")), true);
  assert.equal(recordsClaim(candidate, pom("9.9")), true);
  assert.equal(recordsClaim(candidate, "https://repo1.maven.org/maven2/com/example/old/1.0/other.pom"), false);
  const same = capture(
    pom("1.0"),
    "<project><distributionManagement><relocation><groupId>com.example</groupId>" +
      "<artifactId>old</artifactId></relocation></distributionManagement></project>",
  );
  const noMove = rule("pkg:maven/com.example/old", "vers:maven/1.0", [pom("1.0")]);
  assert.match(registryClaim(noMove, refer(same, pointer), captures(same)).reason ?? "", /does not support/);
  assert.equal(registryClaim(noMove, refer(one, pointer), captures(one)).reason, undefined);
});

test("Composer, Go, PyPI and RustSec flags support only the documented shapes", () => {
  const packagist = "https://packagist.org/packages/vendor/pkg.json";
  const abandoned = capture(packagist, JSON.stringify({ package: { name: "vendor/pkg", abandoned: "vendor/new" } }));
  const composer = rule("pkg:composer/vendor/pkg", "vers:composer/*", [packagist]);
  const wide = registryClaim(composer, refer(abandoned, "/package/abandoned"), captures(abandoned));
  assert.deepEqual({ reason: wide.reason, wide: wide.packageWide }, { reason: undefined, wide: true });
  const renamed = capture(packagist, JSON.stringify({ package: { name: "vendor/other", abandoned: true } }));
  assert.match(
    registryClaim(composer, refer(renamed, "/package/abandoned"), captures(renamed)).reason ?? "",
    /does not support/,
  );
  assert.match(
    registryClaim({ ...composer, event: "end-of-life" }, refer(abandoned, "/package/abandoned"), captures(abandoned))
      .reason ?? "",
    /does not support/,
  );

  const p2 = "https://repo.packagist.org/p2/vendor/pkg.json";
  const versions = capture(
    p2,
    JSON.stringify({ packages: { "vendor/pkg": [{ abandoned: "vendor/new" }, { abandoned: "vendor/new" }] } }),
  );
  const viaP2 = registryClaim(
    rule("pkg:composer/vendor/pkg", "vers:composer/*", [p2]),
    refer(versions, "/packages/vendor~1pkg/0/abandoned"),
    captures(versions),
  );
  assert.equal(viaP2.packageWide, true);

  const pypi = "https://pypi.org/simple/ex/";
  const status = (value: string) => capture(pypi, JSON.stringify({ name: "ex", "project-status": { status: value } }));
  const archived = status("archived");
  assert.equal(
    registryClaim(
      rule("pkg:pypi/ex", "vers:pypi/*", [pypi], "end-of-life"),
      refer(archived, "/project-status/status"),
      captures(archived),
    ).packageWide,
    true,
  );
  const active = status("active");
  assert.match(
    registryClaim(
      rule("pkg:pypi/ex", "vers:pypi/*", [pypi], "end-of-life"),
      refer(active, "/project-status/status"),
      captures(active),
    ).reason ?? "",
    /does not support/,
  );
  const json = "https://pypi.org/pypi/ex/json";
  const classifier = capture(
    json,
    JSON.stringify({ info: { name: "ex", classifiers: ["Development Status :: 7 - Inactive"] } }),
  );
  assert.equal(
    registryClaim(
      rule("pkg:pypi/ex", "vers:pypi/*", [json]),
      refer(classifier, "/info/classifiers/0"),
      captures(classifier),
    ).packageWide,
    true,
  );

  const mod = "https://proxy.golang.org/example.com/legacy/@v/v1.0.0.mod";
  const retracted = capture(mod, "module example.com/legacy\n\nretract v1.0.0\n");
  const goRule = rule("pkg:golang/example.com/legacy", "vers:golang/v1.0.0", [mod]);
  assert.equal(registryClaim(goRule, refer(retracted, "/retractions"), captures(retracted)).reason, undefined);
  const mismatched = rule("pkg:golang/example.com/other", "vers:golang/v1.0.0", [mod]);
  assert.match(registryClaim(mismatched, refer(retracted, "/retractions"), captures(retracted)).reason ?? "", /./);

  const osv = "https://api.osv.dev/v1/vulns/RUSTSEC-2020-0036";
  const advisory = capture(
    osv,
    JSON.stringify({
      id: "RUSTSEC-2020-0036",
      affected: [
        {
          package: { name: "failure", ecosystem: "crates.io" },
          database_specific: { informational: "unmaintained" },
          ranges: [{ type: "SEMVER", events: [{ introduced: "0" }] }],
        },
      ],
    }),
  );
  const crate = rule("pkg:cargo/failure", "vers:cargo/*", [osv]);
  assert.equal(registryClaim(crate, refer(advisory, "/id"), captures(advisory)).packageWide, true);
  assert.match(
    registryClaim(rule("pkg:cargo/other", "vers:cargo/*", [osv]), refer(advisory, "/id"), captures(advisory)).reason ??
      "",
    /does not support/,
  );
});

test("a cargo sparse-index line proves only its own yanked version", () => {
  const url = "https://index.crates.io/by/te/bytes";
  const cargoLine = (name: string, version: string, yanked: boolean) =>
    JSON.stringify({ name, vers: version, cksum: "a".repeat(64), yanked });
  const body = [cargoLine("bytes", "1.0.0", false), cargoLine("bytes", "2.0.0", true), "null"].join("\n");
  const page = capture(url, body);
  const all = captures(page);
  const yanked = rule("pkg:cargo/bytes", "vers:cargo/2.0.0", [url], "removed");
  const reference = refer(page, "/lines/1/yanked");
  assert.deepEqual(recordedClaimPointers(url, body), ["/lines/1/yanked"]);
  assert.equal(registryClaim(yanked, reference, all).reason, undefined);
  assert.match(
    registryClaim(yanked, refer(page, "/lines/0/yanked"), all).reason ?? "",
    /does not support/,
    "a live line proves nothing",
  );
  assert.match(
    registryClaim(yanked, refer(page, "/lines/1"), all).reason ?? "",
    /does not support/,
    "only the yank pointer is evidence",
  );
  assert.match(
    registryClaim(rule("pkg:cargo/other", "vers:cargo/2.0.0", [url], "removed"), reference, all).reason ?? "",
    /does not support/,
    "a line for another crate proves nothing",
  );
  const wrongPath = "https://index.crates.io/wr/on/wrong";
  const wrongPage = capture(wrongPath, body);
  assert.match(
    registryClaim(
      rule("pkg:cargo/bytes", "vers:cargo/2.0.0", [wrongPath], "removed"),
      refer(wrongPage, "/lines/1/yanked"),
      captures(wrongPage),
    ).reason ?? "",
    /does not support/,
    "the index path must identify the crate",
  );
  const prefixed = capture(url, cargoLine("bytes", "v2.0.0", true));
  assert.match(
    registryClaim(yanked, refer(prefixed, "/lines/0/yanked"), captures(prefixed)).reason ?? "",
    /does not support/,
    "a non-canonical version is not evidence",
  );
  const rangeBody = [
    cargoLine("bytes", "1.0.0", true),
    cargoLine("bytes", "2.0.0", false),
    cargoLine("bytes", "v1.5.0", true),
  ].join("\n");
  const rangePage = capture(url, rangeBody);
  const range = rule("pkg:cargo/bytes", "vers:cargo/>=1.0.0|<2.0.0", [url], "removed");
  assert.equal(
    registryClaim(range, refer(rangePage, "/lines/0/yanked"), captures(rangePage)).reason,
    undefined,
    "a non-canonical line cannot widen the published inventory",
  );
  assert.match(
    registryClaim(rule("pkg:cargo/bytes", "vers:cargo/3.0.0", [url], "removed"), reference, all).reason ?? "",
    /do not cover the claimed VERS range/,
  );
  assert.match(
    registryClaim(rule("pkg:cargo/bytes", "vers:cargo/1.0.0|2.0.0", [url], "removed"), reference, all).reason ?? "",
    /do not cover the claimed VERS range/,
  );
});

test("claim pointers are discovered only in recognised registry responses", () => {
  assert.deepEqual(recordedClaimPointers("https://example.com/x", "{}"), []);
  assert.deepEqual(recordedClaimPointers(npmUrl, "{not json"), []);
  assert.deepEqual(recordedClaimPointers(npmUrl, npmBody), [
    "/versions/1.0.0/deprecated",
    "/versions/1.1.0/deprecated",
  ]);
  assert.deepEqual(
    recordedClaimPointers(
      "https://pypi.org/pypi/ex/json",
      JSON.stringify({ info: { classifiers: ["Topic :: X", "Development Status :: 7 - Inactive"] } }),
    ),
    ["/info/classifiers/1"],
  );
  assert.deepEqual(
    recordedClaimPointers(
      "https://pypi.org/simple/ex/",
      JSON.stringify({ "project-status": { status: "archived" }, gone: null }),
    ),
    ["/project-status/status"],
  );

  const candidate = rule("pkg:npm/ex", "vers:npm/>=1.0.0|<1.2.0", [npmUrl]);
  const page = capture(npmUrl, npmBody);
  const references = matchingClaimReferences(
    candidate,
    new Map([
      ["not a url", capture("not a url", "{}")],
      ["https://example.com/", capture("https://example.com/", "{}")],
      [npmUrl, page],
    ]),
  );
  assert.deepEqual(
    references.map(({ pointer }) => pointer),
    ["/versions/1.0.0/deprecated", "/versions/1.1.0/deprecated"],
  );
  const outside = rule("pkg:npm/ex", "vers:npm/>=3.0.0|<4.0.0", [npmUrl]);
  assert.deepEqual(matchingClaimReferences(outside, captures(page)), []);
  assert.equal(ruleKind(candidate, []), "registry-flag");
  assert.equal(ruleKind(rule("pkg:generic/x", "vers:semver/1.0.0", ["not a url"]), []), "vendor-page");
});
