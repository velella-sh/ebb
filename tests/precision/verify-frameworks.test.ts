import assert from "node:assert/strict";
import { test } from "node:test";
import { verifyFramework } from "../../tools/precision/verify-frameworks.js";
import type { RegistryV2Rule } from "../../src/registry.js";

const rails = "https://raw.githubusercontent.com/rails/rails/";
const policy = (series: string) =>
  `Bug Fixes\n---------\n\n**Currently included series:** \`9.0.Z\`.\n\nSecurity Issues\n---------------\n\n**Currently included series:** ${series}.\n`;
const npm = (repository: string) => `{"repository":{"url":"git+https://github.com/${repository}.git"}}`;
const replaces = (name: string) => `{"name":"vendor/all","replace":{"${name}":"self.version"}}`;

const cases = [
  {
    importer: "framework-angular",
    purl: "npm/%40angular/forms",
    vers: "npm/>=20.0.0-0|<21.0.0-0",
    deadline: "2026-11-28",
    pages: {
      "v21.angular.dev":
        "<table><tr><th>Version</th><th>LTS ends</th></tr><tr><td>^20.0.0</td><td>2026-11-28</td></tr></table>",
      "registry.npmjs.org/@angular/forms/20.0.0": npm("angular/angular"),
    },
  },
  {
    importer: "framework-angularjs",
    purl: "npm/angular",
    vers: "npm/>=1.8.0|<1.9.0-0",
    pages: {
      "SECURITY.md": "AngularJS support has officially ended\n| 1.8.x | :x: | All support ended | |",
      "registry.npmjs.org/angular/1.8.0": npm("angular/angular.js"),
    },
  },
  {
    importer: "framework-laravel",
    purl: "composer/illuminate/support",
    vers: "composer/>=8.0.0|<9.0.0-0",
    deadline: "2023-01-24",
    pages: {
      "releases.md": "| Version | Security Fixes Until |\n| --- | --- |\n| 8 | January 24th, 2023 |",
      "composer.json": replaces("illuminate/support"),
    },
  },
  {
    importer: "framework-symfony",
    purl: "composer/symfony/yaml",
    vers: "composer/>=7.2.0|<7.3.0-0",
    deadline: "2025-07-31",
    pages: { "7.2.json": '{"eol":"07/2025"}', "composer.json": replaces("symfony/yaml") },
  },
  {
    importer: "framework-spring-framework",
    purl: "maven/org.springframework/spring-core",
    vers: "maven/>=6.0.0|<6.1.0-alpha",
    deadline: "2024-08-31",
    source: "https://spring.io/blog/announcement/",
    pages: {
      "spring.io":
        "<p>last 6.0.x and 5.3.x releases will be published in August, with the official end of open source support on August 31, 2024.</p>",
      "maven-metadata.xml": "<version>6.0.23</version>",
      "6.0.23.pom": "<artifactId>spring-core</artifactId>",
    },
  },
  {
    importer: "framework-rails",
    purl: "gem/actionpack",
    vers: "gem/>=6.0.0|<6.1.0.a",
    pages: {
      ["a".repeat(40)]: policy("`7.0.Z`, `6.1.Z`"),
      ["b".repeat(40)]: policy("`6.1.Z`, `6.0.Z`"),
      "rails.gemspec": 's.add_dependency "actionpack",    version',
    },
  },
  {
    importer: "kubernetes-gates",
    purl: "generic/kubernetes/feature-gate/Demo",
    vers: "semver/>=1.25.0",
    deadline: "2022-08-23",
    source: "https://kubernetes.io/blog/2022/08/23/kubernetes-v1-25-release/",
    pages: {
      "feature-gates-removed":
        "<table><tr><td><code>Demo</code></td><td>true</td><td>Stable</td><td>1.23</td><td>1.24</td></tr></table>",
      "v1-25-release":
        '<title>Kubernetes v1.25: Combiner</title><meta property="article:published_time" content="2022-08-23T00:00:00+00:00">',
    },
  },
];

for (const { importer, purl, vers, deadline, source, pages } of cases)
  test(importer, async () => {
    const event = importer === "kubernetes-gates" ? "removed" : "end-of-support";
    const urls =
      importer === "framework-rails"
        ? ["a", "b"].map((sha) => `${rails}${sha.repeat(40)}/guides/source/maintenance_policy.md`)
        : [source ?? "https://example.com/"];
    const rule = {
      purl: "pkg:" + purl,
      vers: "vers:" + vers,
      event,
      deadline,
      provenance: { importer },
      sources: urls.map((url) => ({ url })),
    } as RegistryV2Rule;
    const read = async (url: string) => {
      const page = Object.entries(pages).find(([part]) => url.includes(part))?.[1];
      if (page === undefined) throw Error("Unavailable " + url);
      return page;
    };
    assert.equal(await verifyFramework(rule, read), "agree");
    for (const wrong of [
      { event: "deprecated" as const },
      { deadline: "2020-01-01" },
      { vers: rule.vers + "|<99" },
      { replacement: "other" },
    ])
      assert.equal(await verifyFramework({ ...rule, ...wrong }, read), "disagree", JSON.stringify(wrong));
    const stranger = { ...rule, purl: rule.purl.replace(/[^/]+$/, "stranger") };
    // A package the vendor does not list either fails the fetch or is refused; it never agrees.
    assert.notEqual(await verifyFramework(stranger, read).catch(() => "unverified"), "agree");
  });

test("other importers are left to their own verifier", async () => {
  const rule = { purl: "pkg:npm/demo", vers: "vers:npm/*", provenance: { importer: "npm-deprecated" } };
  assert.equal(await verifyFramework(rule as RegistryV2Rule, async () => ""), undefined);
});
