import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import type { RegistryV2Rule } from "../../src/registry.js";
import type { Capture } from "../../tools/rule-checks/machine/claim.js";
import { recordsSuccessor, successorGate } from "../../tools/rule-checks/machine/successor.js";

const fixtures = [
  {
    purl: "pkg:gem/demo",
    vers: "vers:gem/2.0.0",
    url: "https://rubygems.org/api/v1/gems/demo.json",
    body: { name: "demo", version: "2.0.0" },
  },
  {
    purl: "pkg:npm/demo",
    vers: "vers:npm/2.0.0",
    url: "https://registry.npmjs.org/demo/latest",
    body: { name: "demo", version: "2.0.0" },
  },
  {
    purl: "pkg:pypi/demo",
    vers: "vers:pypi/2.0.0",
    url: "https://pypi.org/pypi/demo/json",
    body: { info: { name: "demo", version: "2.0.0" } },
  },
  {
    purl: "pkg:nuget/demo",
    vers: "vers:nuget/2.0.0",
    url: "https://api.nuget.org/v3/registration5-gz-semver2/demo/index.json",
    body: {
      items: [
        {
          items: [
            { catalogEntry: { id: "demo", version: "2.0.0" } },
            { catalogEntry: { id: "demo", version: "1.0.0", deprecation: { reasons: ["Legacy"] } } },
          ],
        },
      ],
    },
  },
  {
    purl: "pkg:composer/demo/package",
    vers: "vers:composer/2.0.0",
    url: "https://packagist.org/packages/demo/package.json",
    body: { package: { name: "demo/package", versions: { "2.0": { version: "2.0", version_normalized: "2.0.0.0" } } } },
  },
  {
    purl: "pkg:golang/example.org/demo",
    vers: "vers:golang/v1.2.0",
    url: "https://proxy.golang.org/example.org/demo/@latest",
    body: { Version: "v1.2.0" },
  },
  {
    purl: "pkg:cargo/demo",
    vers: "vers:cargo/2.0.0",
    url: "https://crates.io/api/v1/crates/demo",
    body: { crate: { id: "demo", max_stable_version: "2.0.0" }, versions: [{ num: "2.0.0", yanked: false }] },
  },
  {
    purl: "pkg:maven/example.group/demo",
    vers: "vers:maven/2.0.0",
    url: "https://repo1.maven.org/maven2/example/group/demo/maven-metadata.xml",
    body: "<metadata><groupId>example.group</groupId><artifactId>demo</artifactId><versioning><release>2.0.0</release><versions><version>2.0.0</version></versions></versioning></metadata>",
  },
];

const base: RegistryV2Rule = {
  id: "npm.old",
  ecosystem: "npm",
  purl: "pkg:npm/old",
  vers: "vers:npm/*",
  event: "deprecated",
  title: "Deprecated",
  summary: "Deprecated",
  severity: "low",
  sources: [],
  provenance: { observedAt: "2026-12-07", reviewedAt: "2026-12-07", reviewer: "fixture", method: "manual" },
};

for (const { purl, vers, url, body } of fixtures) {
  test(`successor approval uses the newest published release for ${purl}`, () => {
    const rule = { ...base, replacement: purl };
    const response = typeof body === "string" ? body : JSON.stringify(body);
    const capture: Capture = {
      url,
      body: response,
      at: "2026-12-07",
      sha256: createHash("sha256").update(response).digest("hex"),
    };
    const captures = new Map([[url, capture]]);
    assert.equal(recordsSuccessor(rule, url), true);
    assert.equal(recordsSuccessor(rule, "https://example.org/other"), false);
    assert.equal(successorGate(rule, new Map(), captures).result, "pass");
    assert.equal(successorGate(rule, new Map(), new Map()).result, "fail");
    const retired = { ...base, id: "retired-release", purl, vers, event: "end-of-life" as const };
    assert.match(successorGate(rule, new Map([[purl, [retired]]]), captures).reason ?? "", /retired-release/);
  });
}

test("plain registry package names and absent replacement fields", () => {
  assert.equal(successorGate(base, new Map(), new Map()).result, "pass");
  const rule = { ...base, replacement: "next" };
  assert.equal(recordsSuccessor(rule, "https://registry.npmjs.org/next/latest"), true);
  assert.equal(
    successorGate({ ...rule, replacement: "a different maintained package" }, new Map(), new Map()).result,
    "skipped",
  );
  const noSuccessor = { reason: "vendor-names-none" as const, source: "https://example.com/" };
  const advice = { ...base, replacement: "A supported release", noSuccessor };
  assert.equal(successorGate(advice, new Map(), new Map()).result, "pass");
  assert.equal(successorGate({ ...advice, replacement: "next" }, new Map(), new Map()).result, "fail");
});

test("an invalid successor range becomes a held gate", () => {
  const rule: RegistryV2Rule = {
    ...base,
    replacements: [{ purl: "pkg:npm/next", name: "Next.js", kind: "upgrade", vers: "vers:npm/^22.0.0" }],
  };
  assert.deepEqual(successorGate(rule, new Map(), new Map()), {
    result: "fail",
    reason: "Invalid successor VERS: vers:npm/^22.0.0",
  });
});

test("a NuGet replacement can name a listed, maintained release below the latest preview", () => {
  const url = "https://api.nuget.org/v3/registration5-gz-semver2/demo/index.json";
  const body = JSON.stringify({
    items: [
      {
        items: ["3.0.0-preview.1", "2.0.0", "1.0.0"].map((version) => ({
          catalogEntry: { version, id: "demo", listed: version !== "1.0.0" },
        })),
      },
    ],
  });
  const captures = new Map([
    [url, { url, body, at: "2026-12-07", sha256: createHash("sha256").update(body).digest("hex") }],
  ]);
  const replacement = { purl: "pkg:nuget/demo", name: "Demo", kind: "upgrade" } as const;
  const testRange = (vers: string) =>
    successorGate({ ...base, replacements: [{ ...replacement, vers }] }, new Map(), captures);
  assert.equal(testRange("vers:nuget/2.0.0").result, "pass");
  assert.match(testRange("vers:nuget/1.0.0").reason ?? "", /no listed successor release/u);
});

test("RubyGems rejects unrelated, malformed and yanked successor releases", () => {
  const url = "https://rubygems.org/api/v1/gems/demo.json";
  const rule = { ...base, replacement: "pkg:gem/demo" };
  for (const fields of [{ name: "other" }, { version: "?" }, { yanked: true }]) {
    const body = JSON.stringify({ name: "demo", version: "1.0.0", ...fields });
    const capture = { url, body, at: "2026-12-19", sha256: createHash("sha256").update(body).digest("hex") };
    assert.equal(successorGate(rule, new Map(), new Map([[url, capture]])).result, "fail");
  }
});

test("a chart successor is judged against its publisher index", () => {
  const url = "https://argoproj.github.io/argo-helm/index.yaml";
  const index = (deprecated: boolean) =>
    new Map([
      [
        url,
        {
          url,
          at: "2026-12-24",
          sha256: "",
          body: `entries:\n  argo-cd:\n    - version: 10.0.0\n      created: "2026-01-01T00:00:00Z"\n      deprecated: ${deprecated}\n`,
        },
      ],
    ]);
  const chart = (vers: string) => ({
    ...base,
    replacements: [
      { purl: "pkg:generic/helm-chart/argo/argo-cd", vers, kind: "successor" as const, name: "argo/argo-cd" },
    ],
  });
  const rule = chart("vers:semver/>=4.0.0");
  assert.ok(recordsSuccessor(rule, url));
  assert.equal(successorGate(rule, new Map(), index(false)).result, "pass");
  assert.equal(successorGate(rule, new Map(), index(true)).result, "fail");
  assert.equal(successorGate(chart("vers:semver/<5.0.0"), new Map(), index(false)).result, "fail");
});
