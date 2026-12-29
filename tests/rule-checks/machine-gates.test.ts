import { extensionClaim, extensionSources } from "../../tools/importers/browser-extensions.js";
import { successorGate } from "../../tools/rule-checks/machine/successor.js";
import { metric } from "../../tools/metrics/header.js";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { at, capture } from "../fixtures/source-page.js";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { test } from "node:test";
import { REGISTRY_V2_SCHEMA_VERSION, validateRegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { readCalendars } from "../../tools/importers/managed-calendars.js";
import { managedCalendarEvidence } from "../../tools/rule-checks/machine/managed.js";
import { loadRegistries } from "../../tools/sources/check-sources.js";
import { gateSets, gateVersion, requiredGates } from "../../tools/rule-checks/gates.js";
import { recordMachineTrail } from "../../tools/rule-checks/machine/backfill.js";
import { recordedClaimPointers, registryClaim, type Capture } from "../../tools/rule-checks/machine/claim.js";
import { readGateEvidence } from "../../tools/rule-checks/machine/recording.js";
import { machineGates } from "../../tools/rule-checks/machine/run.js";
import { vendorFeedClaim } from "../../tools/rule-checks/machine/vendor-feed.js";
import {
  documentedVendorPhases,
  documentedVendorSuccessor,
  vendorClaim,
} from "../../tools/rule-checks/machine/vendor.js";
import { gateTrailIssues } from "../../tools/rule-checks/trail.js";
import type { Locators } from "../../tools/vendor-drift/locator.js";

const go = "https://proxy.golang.org/example.com/legacy/@v/v1.0.0.mod";
const archiveUrl = `https://web.archive.org/web/20261001010203/${go}`;
const original = "module example.com/legacy";
const flagged = `// Deprecated: use the maintained module.\n${original}\n`;

function rule(purl = "pkg:golang/example.com/legacy", vers = "vers:golang/*", url = go): RegistryV2Rule {
  return {
    id: "go.module.example.com.legacy.deprecated",
    ecosystem: "go",
    purl,
    vers,
    event: "deprecated",
    title: "Module is deprecated",
    summary: "The module is deprecated.",
    severity: "low",
    sources: [{ title: "Registry response", url, accessedAt: at }],
    provenance: { observedAt: at, reviewedAt: at, reviewer: "fixture", method: "manual" },
  };
}

const recording = async (file: string, url: string) => {
  const snapshot = JSON.parse(await readFile(file, "utf8")) as { responses?: Capture[]; captures?: Capture[] };
  const entry = (snapshot.responses ?? snapshot.captures)?.find((item) => item.url === url);
  assert.ok(entry?.body, `missing recorded response for ${url}`);
  return entry.body;
};

const seven = [
  [
    "pkg:npm/glob",
    "vers:npm/1.1.0",
    "deprecated",
    "https://registry.npmjs.org/glob",
    "tests/importers/recordings/npm-deprecated-versions.json",
    "/versions/1.1.0/deprecated",
  ],
  [
    "pkg:pypi/pil",
    "vers:pypi/*",
    "end-of-life",
    "https://pypi.org/simple/pil/",
    "tests/importers/recordings/pypi-status.json",
    "/project-status/status",
  ],
  [
    "pkg:nuget/microsoft.aspnetcore.mvc",
    "vers:nuget/1.0.0-rc2-final",
    "deprecated",
    "https://api.nuget.org/v3/registration5-gz-semver2/microsoft.aspnetcore.mvc/index.json",
    "tests/importers/recordings/nuget-deprecation.json",
    "/items/0/items/1/catalogEntry/deprecation",
  ],
  [
    "pkg:composer/doctrine/annotations",
    "vers:composer/*",
    "deprecated",
    "https://packagist.org/packages/list.json?fields[]=abandoned",
    "tests/importers/recordings/packagist-list.json",
    "/packages/doctrine~1annotations/abandoned",
  ],
  [
    "pkg:golang/github.com/azure/go-autorest/autorest/azure/cli",
    "vers:golang/*",
    "deprecated",
    "https://proxy.golang.org/github.com/!azure/go-autorest/autorest/azure/cli/@v/v0.4.7.mod",
    "tools/rule-checks/evidence.json",
    "/module/deprecated",
  ],
  [
    "pkg:cargo/failure",
    "vers:cargo/*",
    "deprecated",
    "https://api.osv.dev/v1/vulns/RUSTSEC-2020-0036",
    "tests/fixtures/rule-gates/RUSTSEC-2020-0036.json",
    "/id",
  ],
  [
    "pkg:maven/mysql/mysql-connector-java",
    "vers:maven/8.0.33",
    "deprecated",
    "https://repo1.maven.org/maven2/mysql/mysql-connector-java/8.0.33/mysql-connector-java-8.0.33.pom",
    "tests/fixtures/rule-gates/mysql-connector-java-8.0.33.pom",
    "/project/distributionManagement/relocation",
  ],
] as const;

test("the versioned map covers both rule kinds and dated claims", () => {
  const undated = [
    "schema",
    "rule-cases",
    "source-reachable",
    "archive-verified",
    "claim-on-source",
    "purl-canonical",
    "range-sane",
    "no-conflict",
    "no-duplicate",
    "successor-valid",
  ];
  assert.equal(gateVersion, "ebb-gates@73");
  for (const kind of Object.keys(gateSets) as (keyof typeof gateSets)[]) {
    assert.deepEqual(requiredGates(kind, {}), undated);
    assert.deepEqual(requiredGates(kind, { deadline: at }), [...undated, "date-on-source"]);
  }
});

test("vendor support requires a distinct published and currently supported successor", () => {
  const alpine = "https://alpinelinux.org/releases/";
  const alpineRule = rule("pkg:generic/alpine", "vers:semver/>=3.22.0|<3.23.0", alpine);
  const alpinePage = capture(
    alpine,
    "<table><tr><th>Branch</th><th>End of support</th><th>Support level</th></tr>" +
      "<tr><td>v3.23</td><td>2027-11-01</td><td>main</td></tr></table>",
  );
  const alpineCaptures = new Map([[alpine, alpinePage]]);
  const nextAlpine = "vers:semver/>=3.23.0|<3.24.0";
  assert.equal(documentedVendorSuccessor(alpineRule, alpineRule.purl, nextAlpine, at, alpineCaptures), true);
  assert.equal(documentedVendorSuccessor(alpineRule, alpineRule.purl, nextAlpine, "2027-11-01", alpineCaptures), false);

  const ruby = "https://www.ruby-lang.org/en/downloads/branches/";
  const rubyRule = rule("pkg:github/ruby/ruby", "vers:gem/>=3.2.0|<3.3.0", ruby);
  const rubyPage = capture(
    ruby,
    "<h3>Ruby 3.4</h3><p>status: normal maintenance<br>release date: 2024-12-25</p>" +
      "<h3>Ruby 3.3</h3><p>status: legacy maintenance<br>release date: 2023-12-25</p>",
  );
  const rubyCaptures = new Map([[ruby, rubyPage]]);
  const nextRuby = "vers:gem/>=3.4.0|<3.5.0";
  assert.equal(documentedVendorSuccessor(rubyRule, rubyRule.purl, nextRuby, at, rubyCaptures), true);
  assert.equal(documentedVendorSuccessor(rubyRule, rubyRule.purl, nextRuby, "2024-12-24", rubyCaptures), false);
  assert.equal(documentedVendorSuccessor(rubyRule, rubyRule.purl, "vers:gem/>=3.3.0|<3.4.0", at, rubyCaptures), false);

  const index = "https://raw.githubusercontent.com/dotnet/core/main/release-notes/releases-index.json";
  const retired = {
    ...rule("pkg:generic/dotnet", "vers:semver/>=3.0.0|<3.1.0", index),
    event: "end-of-support" as const,
    deadline: "2020-03-03",
  };
  const releases = {
    "releases-index": [
      { "channel-version": "3.0", "support-phase": "eol", "eol-date": "2020-03-03" },
      {
        "channel-version": "10.0",
        "support-phase": "active",
        "latest-release-date": "2026-11-10",
        "latest-runtime": "10.0.15",
        "eol-date": "2028-11-14",
      },
    ],
  };
  const dotnetCaptures = new Map([[index, capture(index, JSON.stringify(releases))]]);
  assert.equal(vendorClaim(retired, {}, dotnetCaptures).date, true);
  assert.equal(vendorClaim({ ...retired, deadline: "2020-03-04" }, {}, dotnetCaptures).date, false);
  const nextDotnet = "vers:semver/>=10.0.0|<11.0.0";
  assert.equal(documentedVendorSuccessor(retired, retired.purl, nextDotnet, at, dotnetCaptures), true);
  assert.equal(documentedVendorSuccessor(retired, retired.purl, nextDotnet, "2026-10-10", dotnetCaptures), false);
});

test("the Entity Framework support policy names specific unsupported NuGet branches without a date", () => {
  const url =
    "https://raw.githubusercontent.com/dotnet/EntityFramework.Docs/live/entity-framework/efcore-and-ef6/support.md";
  const retired = {
    ...rule("pkg:nuget/EntityFramework", "vers:nuget/>=6.4.0|<6.5.0-0", url),
    event: "end-of-support" as const,
  };
  const captures = new Map([[url, capture(url, "Versions 6.0, 6.1, and 6.4 are no longer supported.")]]);
  assert.equal(vendorClaim(retired, {}, captures).authoritative, true);
  assert.equal(vendorClaim(retired, {}, captures).date, false);
  assert.equal(vendorClaim({ ...retired, vers: "vers:nuget/>=6.2.0|<6.3.0-0" }, {}, captures).location, undefined);
  assert.equal(vendorClaim({ ...retired, vers: "vers:nuget/>=6.4.0|<6.6.0-0" }, {}, captures).location, undefined);
  assert.equal(vendorClaim({ ...retired, deadline: "2024-05-28" }, {}, captures).location, undefined);
});

test("a future support month verifies a released managed successor without verifying a deadline", async () => {
  const product = "pkg:generic/aws-rds/mariadb";
  const calendars = await readCalendars();
  const calendar = calendars.find(({ purl }) => purl === product)!;
  const table = calendar.tables[0]!;
  const page = capture(
    table.url,
    `<table><tr>${table.headers.map((header) => `<th>${header}</th>`).join("")}</tr>` +
      "<tr><td>MariaDB 11.8</td><td>6 August 2025</td><td>25 August 2025</td><td>June 2028</td>" +
      "<td>June 2028</td></tr></table>",
  );
  const target = "vers:intdot/>=11.8|<11.9";
  const old = rule(product, "vers:intdot/>=10.6|<10.7", table.url);
  const evidence = managedCalendarEvidence([{ ...calendar, tables: [table] }], new Map([[table.url, page]]));
  assert.equal(evidence.supported(old, target, at), true);
  assert.equal(evidence.supported(old, target, "2025-08-24"), false);
  assert.equal(evidence.supported(old, target, "2028-06-01"), false);
  assert.equal(evidence.claim({ ...old, event: "end-of-support", vers: target, deadline: "2028-06-30" }), undefined);
});

test("Kubernetes removal evidence binds the API, removed version, release date and named successor", () => {
  const guide = "https://kubernetes.io/docs/reference/using-api/deprecation-guide/";
  const release = "https://kubernetes.io/blog/2021/08/04/kubernetes-1-22-release-announcement/";
  const ingress: RegistryV2Rule = {
    ...rule("pkg:generic/kubernetes/extensions/Ingress", "vers:semver/1.0.0-beta.1", guide),
    event: "removed",
    deadline: "2021-08-04",
    sources: [
      { title: "Migration guide", url: guide, accessedAt: at },
      { title: "Release announcement", url: release, accessedAt: at },
    ],
  };
  const captures = new Map([
    [
      guide,
      capture(
        guide,
        "The extensions/v1beta1 API version of Ingress is no longer served as of v1.22. " +
          "Migrate manifests and API clients to use the networking.k8s.io/v1 API version, available since v1.19.",
      ),
    ],
    [release, capture(release, '<meta property="article:published_time" content="2021-08-04T00:00:00Z">')],
  ]);
  const successor = "pkg:generic/kubernetes/networking.k8s.io/Ingress";
  assert.equal(vendorClaim(ingress, {}, captures).date, true);
  assert.equal(vendorClaim({ ...ingress, deadline: "2021-08-05" }, {}, captures).date, false);
  assert.equal(vendorClaim({ ...ingress, vers: "vers:semver/1.0.0-beta.2" }, {}, captures).location, undefined);
  assert.equal(documentedVendorSuccessor(ingress, successor, "vers:semver/1.0.0", at, captures), true);
  assert.equal(documentedVendorSuccessor(ingress, successor, "vers:semver/*", at, captures), false);
});

test("Ubuntu package claims require the archived lifecycle and every eligible series", async () => {
  const distro = (await loadRegistries("registry")).find(({ name }) => name === "distro");
  const tar = distro?.registry.rules.find(({ id }) => id === "distro.ubuntu.tar.eol-2029-05-31");
  assert.ok(tar);
  const captures = new Map((await readGateEvidence(".")).captures.map((entry) => [entry.url, entry]));
  assert.equal(vendorFeedClaim(tar, captures)?.date, true);
  assert.equal(vendorFeedClaim({ ...tar, deadline: "2029-06-01" }, captures), undefined);
  assert.equal(vendorFeedClaim({ ...tar, vers: `${tar.vers}|0.0.0-0` }, captures), undefined);
  const earlierSeries = tar.sources.find(({ url }) => url.endsWith("%2Fjammy"));
  assert.ok(earlierSeries?.archiveUrl);
  assert.ok(captures.delete(earlierSeries.archiveUrl));
  assert.equal(vendorFeedClaim(tar, captures), undefined);
});

test("the Helm recovery batch replays the archived publisher flags", async () => {
  const rules = (await loadRegistries("registry")).flatMap(({ registry }) => registry.rules);
  const evaluate = await machineGates(".", rules, "2026-12-08");
  for (const chart of [
    "airbyte.airbyte",
    "argo.argo",
    "argo.argocd-applicationset",
    "argo.argocd-notifications",
    "aws.csi-secrets-store-provider-aws",
  ]) {
    const id = `kubernetes.helm-chart.${chart}.deprecated`;
    const rule = rules.find((entry) => entry.id === id);
    assert.ok(rule, id);
    assert.deepEqual(
      evaluate(rule, true).filter(({ entry }) => entry.result !== "pass"),
      [],
      id,
    );
  }
});

test("Debian package claims require both matching archives and the exact range and date", async () => {
  const rules = (await loadRegistries("registry")).flatMap(({ registry }) => registry.rules);
  const candidate = rules.find(({ id }) => id === "distro.debian.tar.eol-2028-06-30");
  assert.ok(candidate);
  const { captures } = await readGateEvidence(".");
  const byUrl = new Map(captures.map((capture) => [capture.url, capture]));
  assert.equal(vendorFeedClaim(candidate, byUrl)?.date, true);
  assert.equal(vendorFeedClaim({ ...candidate, vers: "vers:deb/0.0.0-0" }, byUrl), undefined);
  assert.equal(vendorFeedClaim({ ...candidate, deadline: "2028-07-01" }, byUrl), undefined);
  for (const { archiveUrl } of candidate.sources) {
    assert.ok(archiveUrl);
    const missingArchive = new Map(byUrl);
    missingArchive.delete(archiveUrl);
    assert.equal(vendorFeedClaim(candidate, missingArchive), undefined);
  }
});

test("developer tool claims bind publisher status, exact range and archive", async () => {
  const rules = (await loadRegistries("registry")).flatMap(({ registry }) => registry.rules);
  const { captures } = await readGateEvidence(".");
  const byUrl = new Map(captures.map((capture) => [capture.url, capture]));
  const dated = rules.find(({ id }) => id === "infrastructure.unity.end-of-life-2021.3");
  const undated = rules.find(({ id }) => id === "infrastructure.godot.end-of-life-4.0");
  if (!dated || !undated) assert.fail("Expected reviewed Unity and Godot rules");
  assert.equal(vendorFeedClaim(dated, byUrl)?.date, true);
  assert.equal(vendorFeedClaim({ ...dated, deadline: "2024-10-16" }, byUrl), undefined);
  const incomplete = new Map(byUrl);
  incomplete.delete(dated.sources[1]!.archiveUrl!);
  assert.equal(vendorFeedClaim(dated, incomplete), undefined);
  assert.equal(vendorFeedClaim(undated, byUrl)?.date, false);
  assert.equal(vendorFeedClaim({ ...undated, vers: "vers:semver/>=4.6.0|<4.7.0" }, byUrl), undefined);
});

test("extension claims require exact vendor scope, dates, symbols and successors", async () => {
  const { rules }: { rules: RegistryV2Rule[] } = JSON.parse(
    await readFile("registry/shards/infrastructure/06-browser-extensions.json", "utf8"),
  );
  const captures = new Map((await readGateEvidence(".")).captures.map((c) => [c.url, c]));
  assert.equal(rules.length, 12);
  for (const rule of rules) {
    assert.ok(extensionClaim(rule, captures), rule.id);
    for (const patch of [
      { vers: "vers:intdot/*" },
      { deadline: "2025-07-24" },
      { usage: [] },
      { replacement: "unknown" },
      { purl: rule.purl + "/other" },
    ]) {
      assert.equal(extensionClaim({ ...rule, ...patch }, captures), undefined);
    }
    for (const { url } of rule.sources) {
      const missing = new Map(captures);
      missing.delete(url);
      assert.equal(extensionClaim(rule, missing), undefined);
    }
  }
  const edge = rules.find((r) => r.sources[0]?.url === extensionSources.edge)!;
  assert.equal(extensionClaim({ ...edge, endOfLifeMonth: "2026-12" }, captures), undefined);
});

test("changes to gate logic require a new version and fingerprint", async () => {
  const files = [
    "src/evidence-gates.ts",
    "tools/contracts/extension-copy.ts",
    "tools/rule-checks/gates.ts",
    "tools/rule-checks/machine/claim.ts",
    "tools/rule-checks/machine/run.ts",
    "tools/rule-checks/machine/jvm.ts",
    "tools/importers/jvm-vendors.ts",
    "tools/importers/jvm-images.ts",
    "tools/purl/generic-policy.ts",
    "tools/rule-checks/machine/vendor.ts",
    "tools/sources/source-independence.ts",
    "tools/rule-checks/machine/drafts.ts",
    "tools/rule-checks/machine/successor.ts",
    "tools/rule-checks/machine/managed.ts",
    "tools/importers/managed-calendars.ts",
    "tools/importers/managed/calendars.json",
    "tools/importers/rustsec.ts",
    "tools/rule-checks/trail.ts",
    "tools/rules/rule-cases.ts",
    "tools/rule-checks/machine/node-deprecation.ts",
    "tools/importers/java-2.ts",
    "tools/importers/go-retract.ts",
    "tools/importers/container-tags.ts",
    "tools/importers/kubernetes-1.ts",
    "tools/importers/kubernetes-gates.ts",
    "tools/importers/helm-deprecated.ts",
    "tools/vendor-drift/extract.ts",
    "tools/rule-checks/machine/vendor-feed.ts",
    "tools/importers/frameworks.ts",
    "tools/importers/server-software.ts",
    "tools/importers/ai-models.ts",
    "tools/importers/distros.ts",
    "tools/importers/os-releases.ts",
    "tools/importers/dev-tools.ts",
    "tools/importers/distro-packages.ts",
    "tools/importers/vendor-lines.ts",
    "tools/importers/vendor-page.ts",
    "tools/importers/vendor-pages.json",
    "tools/importers/adopt.ts",
    "tools/importers/security-md.ts",
    "tools/importers/platform-sunsets.ts",
    "tools/importers/browser-extensions.ts",
    "tools/importers/web-api-removals.ts",
    "tools/importers/library-api-removals.ts",
    "tools/importers/selection/library-api-removals.json",
    "tools/importers/selection/web-api-removals.json",
    "tools/importers/runtime-api-removals.ts",
    "tools/importers/selection/runtime-api-removals.json",
    "tools/importers/repository-archived.ts",
    "tools/importers/support-policies.ts",
    "tools/rule-checks/machine/actions.ts",
    "tools/rule-checks/machine/runner.ts",
  ];
  const digests: Record<string, string> = {
    "ebb-gates@73": "b446cc8a4a758655c52fd26bf1a1776c27d4b3dc9f869b94f569f7ce36e54683",
    "ebb-gates@72": "63c5e789a235d27a1de51e2bbeab12b4997f50794aeca215cc016cb8d4f6c8bd",
    "ebb-gates@71": "b5cc3a3304ccc2d2cd0ce1122ae7523c2b14eb04db8417d17604776c462ac097",
    "ebb-gates@70": "c209d2ce46f19c7140a6268e269935dcf298e86899dab129c97f6f3bc55ed1a1",
    "ebb-gates@69": "aaa1730d9f7054fbb87b09914a63717bca2116aa7ebf830a3aba066c1c7e8e72",
    "ebb-gates@68": "841c728222c1c13b91298e9a1e0948f424c5cd79a5823d9cd5be3f5ca890dda3",
    "ebb-gates@67": "53dd1a71aaff83087d701ead0a2d3a653b0e14b97a1e59f47858a365e2987d76",
    "ebb-gates@66": "c948593d45df228a9327ad0f167e87fd0c6eaaefc87a571429fd6c13c25bc52b",
    "ebb-gates@65": "6ab016a9f8720344abd42c3114ec397ab5a33be60fa5cc1cc89f38c1de5fc002",
    "ebb-gates@64": "b0d57c54fcf71bd1ed0bdbc7687d27d96671032e0d5a774e88706609d8ab3b45",
    "ebb-gates@63": "d8af5cef0e58c0c2622efb9d613963be31878554e77e43f0672363d88c965a62",
    "ebb-gates@62": "a442413623d9704ddd74de2c540354b10b683e07eeca5df26b733f8b27a6d79d",
    "ebb-gates@61": "2f8b6e1f3c4491981315cf8a3e62d570a3f9d05c01a19674971cd067ed7a576c",
    "ebb-gates@60": "ccf1f428eb57b2191cf8125aa77e622727e0212bdaaffac6b3a0a67bf6a3f7b0",
    "ebb-gates@59": "ed422f8721d7d2467fa0545891ec76b20de59cde2e048da8d7ec60821f2aef2d",
    "ebb-gates@58": "d536dad390f9b03ce10d886003b9aab2ff6229c8029140442060acc6ca026c75",
    "ebb-gates@57": "92b72f4188bd303782c15b53ae6cb6bf2105cd289315a061b426724e802b81b2",
    "ebb-gates@56": "6bc99213c0bbf62b6b05dad83bc9522114f51a4bdd88006d2321a53af546ffaa",
    "ebb-gates@55": "d48d673cc5ca815610e751d392d754f23167f4b2f87f102746db18eb9ad52c77",
    "ebb-gates@54": "30d10dd3a8beb5dc5528b0b6ac3267a8151d68755b131bdf61ce0ded9e3601f3",
    "ebb-gates@53": "788970d8896dfc51e98f1bf3cf894c001eaf80506e0a95181abb47021bfe5e6b",
    "ebb-gates@52": "7f496eb9dce595d4ea5ea8168d9ad06ada612c8c2981a30de6155a3fac336fe7",
    "ebb-gates@51": "ce21b1f99fc720b6ddb363dece5a5575ccdeaab65e187f76c7a3d8c31045a040",
    "ebb-gates@50": "55165566180958bf931540d355c9e6de41faa52b0b79b9282731316b9ddb503b",
    "ebb-gates@49": "be8b74dd27486e50cc18a9b43b8e0175828db8cc76895dc2fdd7973304658559",
    "ebb-gates@48": "9ccd311d083494a36df713bc3286e20179bb651f70c2f568f7e44e9d3de08edd",
    "ebb-gates@47": "bb527b2694c122162eff9ce2855bb5ba11e573bb6e04cac5c29cab92090056c0",
    "ebb-gates@46": "1ddca08ca9ac04aa99fef0c2994ce17ac4ede734b4efebf0ccf1f1a7aa751155",
    "ebb-gates@45": "e6a0454282846275c16dd881cf923498307d38c91547cf26fee9047fecb81dd8",
    "ebb-gates@44": "7adce0e0b0a8ba21e42115bee847318e8ffa0da3399d0c349e734706682719f6",
    "ebb-gates@43": "6d46962fc9222cbc77e3f6b468bf80d2b99c52e04ded27a8511c0329409ceed8",
    "ebb-gates@42": "4eaace516d4491102da9849030954fe08ea6e4739546fd8faea182773c41bae4",
    "ebb-gates@41": "972815644391bc3d62fe4ce2075122a7cc2701080d13ee39671ef4c556110d42",
    "ebb-gates@40": "fe18c4088d633975ce1883f137637d664321d79d7cdb0ba98c826889d76a9a67",
    "ebb-gates@39": "1ecb50716e1125bb63a3102cf77cfd76b73e430c5aadc78845b92fe2b6993562",
    "ebb-gates@38": "e2b26216cbf5b15f8985842c459764bb96ae27f493756db96d124ea51f5df6c5",
    "ebb-gates@37": "b44823552a29ac1243fd09acf7370e77229b3b268278ff7a6c6e60b156fd4219",
    "ebb-gates@36": "9aa896477c686d6964df35141e2d69a5b5afa0a1fc0d273e402c38f6e1868f50",
    "ebb-gates@35": "a677e7e342273ad6c3994e2210311b6e65edca7f85e22b59e47f88030baca868",
    "ebb-gates@34": "3a2115bd0a37470514c8d92efe8ec801464c4e9c9ff9b731c2ad41fac7e35cb1",
    "ebb-gates@33": "6a9dbffdd271b25fc25eb19c66dd4189f2dc16c03c2db63b44e49b04780371e5",
    "ebb-gates@32": "3943d3991545d6c291d32af6bd136183afefc3ac2c6e13586aa66a0d4ddcdd9f",
    "ebb-gates@31": "0e1d16ff474de027fa657bee65f91a19974b281835ab0ace9a2e80274ca2106e",
    "ebb-gates@30": "7af957eb48445eb97d24f7a0e0e5e833d740dea6c3e13ad975f09170a85e6617",
    "ebb-gates@29": "ea0a5637e8457ac61095462a3734d877b4550acb1b1e3bd9f15232391a774e36",
    "ebb-gates@28": "d9db9fd00b1dd472e22710813a709cc041b400f383bd4e0ea8232348977e9215",
    "ebb-gates@27": "49acaae15e6888eaba73dcdd88fc4700a189b732d1a958ff3645db50dd7a2c7a",
    "ebb-gates@26": "a0d246bac578745694a1c3ea504a51929298ef7b71465b471a2379c7ea9f3403",
    "ebb-gates@25": "127c7b9060d5c6cee01813cf49a060cb357f05660291cb7eb9c6a304b021c178",
    "ebb-gates@24": "5d9cc15aa56887a689aacca6693e34a4fa83b43fdc4e8666df897eba21bbd3ac",
    "ebb-gates@23": "891c3ba0c8263d3b0bb059e77be5aaac861e184bc4df46e2d465288d59979897",
    "ebb-gates@22": "7694878a3e6868a2713fb2d7017076a7814d989f946b8ec359ceb13993d77104",
    // #2304 changed only relative import paths in the gate sources.
    "ebb-gates@21": "907b6445079ed50e0da84a6c6113fef04b772be9cfc28b553fc6fe67d4905cf9",
    "ebb-gates@20": "215d0271c9f531c486e87a485a7481df99cf4564e46dc99d9b801fdbd3fa1e1c",
    "ebb-gates@19": "63d618e4b55bc7fa5b144b4d06c2b27147e837df9282f0ec57193dd42a4422e5",
    "ebb-gates@18": "17e2c4e69cd4d4bbcbee6763cf1e836a1271e21ed148b7c364b53857dff96a23",
    "ebb-gates@17": "e6912ac72d5693289760ae2e4f7cb770c29dcd3aec9839fb96a27b8b0ad08838",
    "ebb-gates@16": "41a381ab1045b71d19ad6da3165993a66dd95e7912f43b7bb76be2cc7518b3ec",
    "ebb-gates@15": "06dab9e4b76a581878ea7208a170cb56058733d6550ec8c7f8d4a88785b6d809",
    "ebb-gates@14": "7d124641387966a92c9e744cc5325bee20584533986ad1bb2aadfa7fbd46bea3",
    "ebb-gates@13": "9ed353ae497af94e8acc9ee81dcce06e84bc09d1f92b1a2ba356672b8b813b7b",
    "ebb-gates@12": "23bdf03b1744ee1379c4c538854233e2a15f55dd65d8a4c9fa3718ed84ce1bd8",
    "ebb-gates@11": "af8d7a812e78302a7b8c5cf6b59a6a9c4d150ea442a526744ccd0a85e4fe9f54",
    "ebb-gates@10": "226e6f243f84454665b21f054a20c3cc6c2cc6b0db7659b06e2ab3cffb96dd0e",
    "ebb-gates@9": "8278fb1f961d92d4be55f4afaa310f1478089bc13eff2bd601a8c74c6ce76c0a",
    "ebb-gates@8": "d8887015898c6f4d85c4fafa7839010aea8ae9e019d06eda29ccd0ee22d284e8",
    "ebb-gates@7": "ebbe27bf87a002a2ef17fa5a61fcac1bb05b4a8ecb2ccd697207cd6f4ab62025",
    "ebb-gates@6": "f3d4b2f9a0a61339b29f425894df99c76476fc7fed519bcb61e754164026bf1d",
    "ebb-gates@5": "b91b2549420aded8e527a0c2554ae597244c15f1035fad84a378cd54b50fd447",
    "ebb-gates@4": "09fb215ee568a3a55788e441d46bbda3c53ac017a98cfb9cb2199d2e9f50ae99",
    "ebb-gates@3": "98ebb07e9b5abbeabcbbe9e918c6855e51d778c5d15d402577da0286b1fc24f5",
    "ebb-gates@2": "eb5dc6eb108128963b0ae7898921f01db59a9ab38b72a307e63e91f1bd6fdfa5",
    "ebb-gates@1": "74c94928bc6ead179e023f2f227c3d8953e0ce8b1980c605db23b034243f998e",
  };
  const hash = createHash("sha256");
  for (const file of files) hash.update((await readFile(file, "utf8")).replaceAll("\r\n", "\n"));
  assert.equal(hash.digest("hex"), digests[gateVersion], "Bump the gate version when changing its logic");
});

for (const [purl, vers, event, url, file, pointer] of seven) {
  test(`replays ${purl}'s registry flag and detects a missing flag or altered digest`, async () => {
    const candidate = { ...rule(purl, vers, url), event };
    const body = file.startsWith("tests/fixtures/rule-gates/")
      ? await readFile(file, "utf8")
      : await recording(file, url);
    assert.ok(recordedClaimPointers(url, body).includes(pointer));
    const saved = capture(url, body);
    const reference = { url, pointer, sha256: saved.sha256 };
    const captures = new Map([[url, saved]]);
    assert.ok(registryClaim(candidate, [reference], captures).location);
    assert.match(registryClaim(candidate, [{ ...reference, sha256: "wrong" }], captures).reason ?? "", /SHA-256/);
    const empty = capture(url, "{}");
    assert.match(
      registryClaim(candidate, [{ ...reference, sha256: empty.sha256 }], new Map([[url, empty]])).reason ?? "",
      /does not support/,
    );
    assert.match(
      registryClaim(candidate, [{ ...reference, pointer: "/missing" }], captures).reason ?? "",
      /does not support/,
    );
    if (!vers.endsWith("/*")) {
      assert.match(
        registryClaim({ ...candidate, vers: vers.replace(/\/.*$/, "/*") }, [reference], captures).reason ?? "",
        /range/,
      );
    }
  });
}

test("a registry range needs flags for every published version it matches", () => {
  const url = "https://registry.npmjs.org/demo";
  const candidate = rule("pkg:npm/demo", "vers:npm/>=1.0.0|<2.0.0", url);
  const saved = capture(
    url,
    JSON.stringify({
      name: "demo",
      versions: { "1.0.0": { deprecated: "Old" }, "1.1.0": { deprecated: "Old" }, "2.0.0": {} },
    }),
  );
  const captures = new Map([[url, saved]]);
  const flags = ["/versions/1.0.0/deprecated", "/versions/1.1.0/deprecated"].map((pointer) => ({
    url,
    pointer,
    sha256: saved.sha256,
  }));
  assert.ok(registryClaim(candidate, flags, captures).location);
  assert.match(registryClaim(candidate, flags.slice(0, 1), captures).reason ?? "", /range/);
  assert.match(registryClaim({ ...candidate, vers: "vers:npm/*" }, flags, captures).reason ?? "", /range/);
});

test("vendor claim and deadline must be in the unique release block", () => {
  const url = "https://vendor.example/lifecycle";
  const vendor = {
    ...rule("pkg:generic/runtime", "vers:semver/>=20.0.0|<21.0.0", url),
    event: "end-of-life" as const,
    deadline: "2026-04-30",
  };
  const locator: Locators = {
    [url]: [
      {
        kind: "html-table",
        lineHeader: "Release",
        dateHeader: "End of life",
        targets: [{ ruleId: vendor.id, line: "v20" }],
      },
    ],
  };
  const html =
    "<table><tr><th>Release</th><th>End of life</th></tr><tr><td>v20</td><td>April 30, 2026</td></tr></table>";
  const find = (body: string) => vendorClaim(vendor, locator, new Map([[url, capture(url, body)]]));
  assert.equal(find(html).date, true);
  assert.match(find(html).location ?? "", /v20.*End of life/);
  assert.equal(find(html.replace("April 30", "April 29")).date, false);
  assert.match(find(html + html).reason ?? "", /unambiguous/);
});

const vendorSnapshots = [
  {
    file: "vendor-41.json",
    purl: "pkg:github/nodejs/node",
    range: "vers:semver/>=20.0.0|<21.0.0",
    event: "end-of-life",
    date: "2026-04-30",
    line: "v20",
    locator: { kind: "json-pointer", pointer: "/{line}/end" },
  },
  {
    file: "vendor-23.html",
    purl: "pkg:github/python/cpython",
    range: "vers:pypi/>=3.10|<3.11",
    event: "end-of-life",
    date: "2026-10-01",
    line: "3.10",
    locator: { kind: "html-table", lineHeader: "Branch", dateHeader: "End of life" },
  },
  {
    file: "vendor-28.html",
    purl: "pkg:generic/postgresql",
    range: "vers:semver/>=13.0.0|<14.0.0",
    event: "end-of-life",
    date: "2025-11-13",
    line: "13",
    locator: { kind: "html-table", lineHeader: "Version", dateHeader: "Final Release" },
  },
  {
    file: "vendor-0.html",
    purl: "pkg:generic/aws-lambda-runtime/java25",
    range: "vers:semver/*",
    event: "scheduled-end-of-life",
    date: "2029-06-30",
    line: "java25",
    locator: { kind: "html-table", lineHeader: "Identifier", dateHeader: "Deprecation date" },
  },
  {
    file: "vendor-36.html",
    purl: "pkg:github/kubernetes/kubernetes",
    range: "vers:semver/>=1.34.0|<1.35.0",
    event: "end-of-life",
    date: "2026-10-27",
    line: "1.34",
    locator: { kind: "html-table", lineHeader: "Minor Version", dateHeader: "End Of Life Date" },
  },
] as const;

const vendorURLs = JSON.parse(await readFile("tests/fixtures/vendor-drift/sources.json", "utf8")) as Record<
  string,
  string
>;
for (const { file, purl, range, event, date, line, locator } of vendorSnapshots) {
  test(`replays the recorded vendor block for ${purl}`, async () => {
    const url = Object.keys(vendorURLs).find((url) => vendorURLs[url] === file);
    assert.ok(url, `missing vendor URL for ${file}`);
    const snapshot = await readFile(join("tests/fixtures/vendor-drift", file), "utf8");
    const candidate = { ...rule(purl, range, url), event, deadline: date };
    const locators = { [url]: [{ ...locator, targets: [{ ruleId: candidate.id, line }] }] };
    const captures = new Map([[url, capture(url, snapshot)]]);
    assert.ok(vendorClaim(candidate, locators, captures).location);
    assert.equal(vendorClaim(candidate, locators, captures).date, true);
    assert.equal(vendorClaim({ ...candidate, deadline: "2020-01-01" }, locators, captures).date, false);
  });
}

test("vendor-dated PHP phases can share one release range only with independent phase dates", () => {
  const url = "https://www.php.net/supported-versions.php";
  const body =
    "<table><tr><th>Branch</th><th>Active Support Until</th><th>Security Support Until</th></tr>" +
    "<tr><td>8.3</td><td>31 Dec 2025</td><td>31 Dec 2027</td></tr></table>";
  const captures = new Map([[url, capture(url, body)]]);
  const candidate = rule("pkg:generic/php", "vers:semver/>=8.3.0|<8.4.0", url);
  const active = { ...candidate, event: "end-of-active-support" as const, deadline: "2025-12-31" };
  const security = { ...candidate, event: "scheduled-end-of-life" as const, deadline: "2027-12-31" };
  assert.equal(documentedVendorPhases(active, security, captures), true);
  assert.equal(documentedVendorPhases(active, { ...security, deadline: "2027-12-30" }, captures), false);
});

test("the Packagist package flag proves abandonment only for the named package", () => {
  const url = "https://packagist.org/packages/example/demo.json";
  const body = JSON.stringify({ package: { name: "example/demo", abandoned: "example/replacement" } });
  const response = capture(url, body);
  const captures = new Map([[url, response]]);
  const claims = [{ url, pointer: "/package/abandoned", sha256: response.sha256 }];
  const candidate = rule("pkg:composer/example/demo", "vers:composer/*", url);
  assert.equal(registryClaim(candidate, claims, captures).packageWide, true);
  assert.equal(
    registryClaim({ ...candidate, purl: "pkg:composer/example/other" }, claims, captures).location,
    undefined,
  );
});

test("a Go retraction proves its exact closed interval", () => {
  const body = `${original}\nretract [v1.0.0, v1.2.0]\n`;
  const live = capture(go, body);
  assert.deepEqual(recordedClaimPointers(go, body), ["/retractions"]);
  const captures = new Map([[go, live]]);
  const refs = [{ url: go, pointer: "/retractions", sha256: live.sha256 }];
  const candidate = rule("pkg:golang/example.com/legacy", "vers:golang/>=v1.0.0|<=v1.2.0");
  assert.equal(registryClaim(candidate, refs, captures).packageWide, false);
  assert.ok(registryClaim(candidate, refs, captures).location);
  assert.equal(registryClaim({ ...candidate, vers: "vers:golang/*" }, refs, captures).location, undefined);
});

test("a compact npm archive must agree with the publisher's recorded version flags", async () => {
  const url = "https://registry.npmjs.org/example";
  const body = JSON.stringify({
    url,
    name: "example",
    upstreamSha256: "b".repeat(64),
    versions: { "1.0.0": { deprecated: "Retired" } },
  });
  const digest = createHash("sha256").update(body).digest("hex");
  const pin = `https://raw.githubusercontent.com/velella-sh/ebb/${"a".repeat(40)}/importer-evidence/reverify/${at}/${digest}.snapshot`;
  const candidate = rule("pkg:npm/example", "vers:npm/1.0.0", url);
  candidate.sources[0] = { ...candidate.sources[0]!, archiveUrl: pin, archivedAt: at };
  const archived = capture(pin, body);
  const run = async (deprecated: string) => {
    const live = capture(url, JSON.stringify({ name: "example", versions: { "1.0.0": { deprecated }, "2.0.0": {} } }));
    const evaluate = await machineGates(".", [candidate], at, { captures: [live, archived], claims: {} });
    return evaluate(candidate, true).find(({ entry }) => entry.check === "archive-verified")?.entry.result;
  };
  assert.equal(await run("Retired"), "pass");
  assert.equal(await run("Different publisher flag"), "fail");
});

test("a pinned NuGet recording must bind the same registry response bytes and date", async () => {
  const url = "https://api.nuget.org/v3/registration5-gz-semver2/example/index.json";
  const pin = `https://raw.githubusercontent.com/velella-sh/ebb/${"a".repeat(40)}/importer-evidence/nuget/${at}/example.json`;
  const candidate = rule("pkg:nuget/Example", "vers:nuget/1.0.0", url);
  candidate.sources[0] = { ...candidate.sources[0]!, archiveUrl: pin, archivedAt: at };
  const live = capture(url, '{"items":[]}');
  const run = async (observedBodySha256: string, capturedAt = at) => {
    const archived = capture(
      pin,
      JSON.stringify({ package: "Example", capturedAt, responses: [{ url, observedBodySha256 }] }),
    );
    const evaluate = await machineGates(".", [candidate], at, { captures: [live, archived], claims: {} });
    return evaluate(candidate, true).find(({ entry }) => entry.check === "archive-verified")?.entry.result;
  };
  assert.equal(await run(live.sha256), "pass");
  assert.equal(await run("0".repeat(64)), "fail");
  assert.equal(await run(live.sha256, "2026-12-06"), "fail");
});

test("the three elapsed transitions replay the published product evidence", async () => {
  const ids = new Set([
    "ci-images.azure-pipelines.macos-14",
    "npm.package.angular.core.v20.scheduled-end-of-life",
    "serverless.azure-app-service.dotnet-8-0",
  ]);
  const rules = (await loadRegistries("registry")).flatMap(({ registry }) => registry.rules);
  const transitioned = rules.filter(({ id }) => ids.has(id));
  assert.equal(transitioned.length, ids.size);
  const evaluate = await machineGates(".", rules, "2026-12-09");
  for (const candidate of transitioned) {
    assert.ok(candidate.event !== "scheduled-end-of-life", candidate.id);
    assert.ok(
      evaluate(candidate, true).every(({ entry }) => entry.result === "pass"),
      candidate.id,
    );
  }
});

test("required outcomes are recomputed before a recorded trail can approve a rule", async () => {
  const root = await mkdtemp(join(tmpdir(), "ebb-machine-gates-"));
  try {
    const candidate = rule();
    candidate.sources[0] = { ...candidate.sources[0]!, archiveUrl, archivedAt: "2026-10-01" };
    const live = capture(go, flagged);
    const setup = async (changed: RegistryV2Rule) => {
      const run = await machineGates(root, [changed], at);
      return run(changed, false);
    };
    await mkdir(join(root, "cases"));
    await mkdir(join(root, "tools/rule-checks"), { recursive: true });
    await writeFile(
      join(root, "cases/go.json"),
      JSON.stringify({
        cases: [{ purl: candidate.purl, version: "v1.0.0", rules: [candidate.id] }],
      }),
    );
    const missing = await setup(candidate);
    assert.equal(missing.find(({ entry }) => entry.check === "source-reachable")?.entry.result, "skipped");
    assert.equal(missing.find(({ entry }) => entry.check === "archive-verified")?.entry.result, "skipped");
    await writeFile(
      join(root, "tools/rule-checks/evidence.json"),
      JSON.stringify({
        captures: [live, capture(archiveUrl, flagged)],
        claims: { [candidate.id]: [{ url: go, pointer: "/module/deprecated", sha256: live.sha256 }] },
      }),
    );
    const passing = await setup(candidate);
    assert.deepEqual(
      passing.filter(({ entry }) => entry.result !== "pass"),
      [],
    );
    const registryDir = join(root, "registry");
    const registryFile = join(registryDir, "go.json");
    const unverified = { ...rule("pkg:golang/example.com/unverified"), id: "go.module.unverified.deprecated" };
    await mkdir(registryDir);
    await writeFile(
      registryFile,
      JSON.stringify({
        schemaVersion: REGISTRY_V2_SCHEMA_VERSION,
        ecosystem: "go",
        rules: [{ ...candidate, confidence: "likely" }, unverified],
      }),
    );
    const cli = (...args: string[]) =>
      spawnSync(process.execPath, [resolve("dist/tools/rules/review-trail.js"), "--at", at, ...args], {
        cwd: root,
        encoding: "utf8",
      });
    const invalid = cli("--migrate-confidence");
    assert.equal(invalid.status, 1);
    assert.match(invalid.stderr, /requires an offline --baseline run/u);
    const baseline = cli("--baseline", "--migrate-confidence", "--write");
    assert.equal(baseline.status, 0, baseline.stderr);
    const result = JSON.parse(baseline.stdout);
    assert.deepEqual(result.changed, ["registry/go.json"]);
    assert.equal(result.summary.registries.go.passed, 1);
    assert.equal(result.summary.registries.go.blocked, 1);
    assert.ok(result.failures[unverified.id]);
    const written = validateRegistryV2(await readFile(registryFile, "utf8"));
    assert.equal(written.rules[0]?.provenance.reviewer, gateVersion);
    assert.equal(written.rules[0]?.confidence, "confirmed");
    assert.deepEqual(
      JSON.parse(await readFile(join(root, "metrics/gates/baseline.json"), "utf8")),
      metric(result.summary),
    );
    const confidence = JSON.parse(await readFile(join(root, "metrics/confidence/before-after.json"), "utf8"));
    assert.deepEqual(confidence.after, { confirmed: 1, likely: 0, tentative: 1 });
    assert.equal(confidence.registryFlagsLikelyToConfirmed, 1);
    const git = (...args: string[]) => execFileSync("git", args, { cwd: root });
    git("init", "--quiet");
    git("add", "registry/go.json");
    git(
      "-c",
      "user.name=Fixture",
      "-c",
      "user.email=fixture@example.test",
      "-c",
      "commit.gpgsign=false",
      "commit",
      "--quiet",
      "-m",
      "Record fixture",
    );
    const recording = join(root, "response.json");
    const response = {
      schemaVersion: "ebb.importer-recording.v1",
      importer: "go-fixture",
      recordedAt: at,
      responses: [
        { url: go, body: flagged, sha256: live.sha256 },
        { url: "https://example.test/unavailable", error: "HTTP 404" },
      ],
    };
    const noWrite = cli("--base", "HEAD", "--recording", recording, candidate.id);
    assert.equal(noWrite.status, 1);
    assert.match(noWrite.stderr, /--recording requires --write/u);
    await writeFile(recording, JSON.stringify({ ...response, synthetic: true }));
    const synthetic = cli("--base", "HEAD", "--recording", recording, "--write", candidate.id);
    assert.equal(synthetic.status, 1);
    assert.match(synthetic.stderr, /Synthetic recordings cannot serve as rule evidence/u);
    await writeFile(recording, JSON.stringify(response));
    const refreshed = cli("--base", "HEAD", "--recording", recording, "--write", candidate.id);
    assert.equal(refreshed.status, 0, refreshed.stderr);
    assert.equal(JSON.parse(refreshed.stdout).summary.registries.go.passed, 1);
    const recorded = JSON.parse(await readFile(join(root, "tools/rule-checks/evidence.json"), "utf8"));
    assert.equal(recorded.captures.length, 2);
    assert.deepEqual(recorded.claims[candidate.id], [{ url: go, pointer: "/module/deprecated", sha256: live.sha256 }]);
    const change = { file: "registry/go.json", rule: { ...candidate }, before: undefined };
    assert.ok(gateTrailIssues(change, candidate, passing).length);
    recordMachineTrail(
      candidate,
      passing.map(({ entry }) => entry),
      at,
      true,
    );
    assert.deepEqual(gateTrailIssues(change, candidate, passing), []);
    const forged = { ...candidate, event: "removed" as const };
    assert.ok(
      gateTrailIssues(change, forged, await setup(forged)).some(({ message }) => message.startsWith("claim-on-source")),
    );

    const missingSuccessor = { ...candidate, replacement: "pkg:npm/missing" };
    assert.match(
      (await setup(missingSuccessor)).find(({ entry }) => entry.check === "successor-valid")?.reason ?? "",
      /no registry evidence/,
    );
    const active = {
      ...rule("pkg:npm/active", "vers:npm/1.0.0"),
      id: "npm.active.future",
      event: "scheduled-end-of-life" as const,
      deadline: "2029-01-01",
    };
    const withSuccessor = { ...candidate, replacement: active.purl };
    const using = async (successor: RegistryV2Rule) => {
      const run = await machineGates(root, [withSuccessor, successor], at);
      return run(withSuccessor, true).find(({ entry }) => entry.check === "successor-valid");
    };
    assert.equal((await using(active))?.entry.result, "pass");
    assert.match((await using({ ...active, event: "end-of-life", vers: "vers:npm/*" }))?.reason ?? "", /covered by/);

    const other = { ...candidate, id: "go.module.other", deadline: "2020-01-01" };
    const compare = await machineGates(root, [candidate, other], at);
    for (const name of ["no-conflict", "no-duplicate"]) {
      assert.match(compare(candidate, true).find(({ entry }) => entry.check === name)?.reason ?? "", /go.module.other/);
    }
    const drafts = join(root, "tools/rule-checks/drafts");
    await mkdir(drafts);
    const draft = {
      ...candidate,
      id: "go.draft.conflict",
      event: "removed",
      provenance: {
        ...candidate.provenance,
        reviewer: "ebb-importer",
      },
    };
    await writeFile(
      join(drafts, "go.json"),
      JSON.stringify({
        importer: "go-fixture",
        ecosystem: "go",
        observedAt: at,
        rules: [draft],
        notes: [],
      }),
    );
    const outcomes = await setup(candidate);
    assert.match(outcomes.find(({ entry }) => entry.check === "no-conflict")?.reason ?? "", /go.draft.conflict/);
    assert.equal(outcomes.find(({ entry }) => entry.check === "no-duplicate")?.entry.result, "pass");

    const alias = { ...rule("pkg:generic/azure-kubernetes-service", "vers:semver/*"), ecosystem: "kubernetes" };
    assert.equal(compare(alias, false).find(({ entry }) => entry.check === "purl-canonical")?.entry.result, "fail");
    const generic = { ...rule("pkg:generic/nodejs", "vers:semver/*"), ecosystem: "nodejs" };
    assert.equal((await setup(generic)).find(({ entry }) => entry.check === "purl-canonical")?.entry.result, "fail");
    assert.equal(compare(generic, true).find(({ entry }) => entry.check === "purl-canonical")?.entry.result, "pass");
  } finally {
    await rm(root, { force: true, recursive: true });
  }
});

test("replays the recorded Docker, managed Kubernetes and removed feature-gate evidence", async () => {
  const rules = (await loadRegistries("registry")).flatMap(({ registry }) => registry.rules);
  const evaluate = await machineGates(".", rules, "2026-12-13");
  for (const id of [
    "container.postgres.eol-14-and-older",
    "container.postgres.eol-15",
    "container.host-sles.eol-15.7",
    "container.host-sles.eol-16.0",
    "kubernetes.azure-aks.1-34",
    "kubernetes.amazon-eks.1-34",
    "kubernetes.managed.amazon-eks.1.34.0.extended",
    "kubernetes.feature-gate.admissionwebhookmatchconditions.removed",
  ]) {
    const rule = rules.find((entry) => entry.id === id);
    assert.ok(rule, id);
    const failed = evaluate(rule, true).filter(({ entry }) => entry.tool === gateVersion && entry.result !== "pass");
    // The historical extended-support rule can lack an independent verified archive.
    // Its separate, vendor-confirmed phase must never trigger either duplicate gate.
    if (id.endsWith(".extended")) {
      assert.ok(
        !failed.some(({ entry }) => entry.check === "no-conflict" || entry.check === "no-duplicate"),
        JSON.stringify(failed),
      );
    } else {
      assert.deepEqual(failed, [], id);
    }
  }
  const featureGate = rules.find(({ id }) => id === "kubernetes.feature-gate.admissionwebhookmatchconditions.removed")!;
  const wrongDay = evaluate({ ...featureGate, deadline: "2025-04-24" }, true);
  assert.equal(wrongDay.find(({ entry }) => entry.check === "date-on-source")?.entry.result, "fail");
});

test("source rules for different APIs in one release are neither duplicates nor conflicts", async () => {
  const removed = (id: string, symbol: string): RegistryV2Rule => ({
    ...rule(),
    id,
    usageScope: "source",
    usage: [{ kind: "symbol", language: "python", module: "locale", symbol, shape: "reference" }],
  });
  const first = removed("first", "format");
  const results = async (other: RegistryV2Rule) =>
    Object.fromEntries(
      (await machineGates(process.cwd(), [first, other], at))(first, false).map(({ entry }) => [
        entry.check,
        entry.result,
      ]),
    );
  const distinct = await results({ ...removed("second", "resetlocale"), deadline: "2030-01-01" });
  assert.equal(distinct["no-duplicate"], "pass");
  assert.equal(distinct["no-conflict"], "pass");
  assert.equal((await results(removed("second", "format")))["no-duplicate"], "fail");
});

test("a source rule may name another API of its own component as successor", () => {
  const removed: RegistryV2Rule = {
    ...rule(),
    usageScope: "source",
    replacements: [{ purl: rule().purl, name: "other.Api", kind: "successor" }],
  };
  assert.equal(successorGate(removed, new Map(), new Map()).result, "pass");
  const { usageScope: _, ...component } = removed;
  assert.equal(successorGate(component, new Map(), new Map()).result, "fail");
});
