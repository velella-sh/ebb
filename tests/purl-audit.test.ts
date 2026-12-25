import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { test } from "node:test";
import {
  auditGenericPurls,
  readRepositoryReviews,
  remainingIdentities,
  migrationMarkdown,
} from "../tools/purl/purl-audit.js";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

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
  assert.equal(reviews.length, 19);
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
    execFileSync(process.execPath, ["dist/tools/purl/purl-audit.js", option], { encoding: "utf8" });
  const heading = "## Rules migrated in 0.2.5\n\n";
  const migration = readFileSync("docs/MIGRATION-canonical-purls.md", "utf8");
  assert.equal(migration.slice(migration.indexOf(heading) + heading.length), audit("--migration-md"));
  // Rule counts move with every data promotion; the identities and their reasons must not.
  const identities = (items: { rules: number }[]) => items.map(({ rules: _rules, ...item }) => item);
  assert.deepEqual(
    identities(JSON.parse(readFileSync("metrics/purl/remaining.json", "utf8")).items),
    identities(JSON.parse(audit("--remaining"))),
  );
});

const script = resolve("dist/tools/purl/purl-audit.js");

const rule = (id: string, purl: string, ecosystem: string, url = "https://example.com/s") => ({
  id,
  purl,
  ecosystem,
  sources: [{ title: "s", url }],
});

function repository() {
  const root = mkdtempSync(join(tmpdir(), "ebb-purl-audit-"));
  const git = (...args: string[]) =>
    execFileSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", ...args], { cwd: root, stdio: "pipe" });
  git("init", "-q");
  mkdirSync(join(root, "registry/tables"), { recursive: true });
  mkdirSync(join(root, "metrics/purl"), { recursive: true });
  const write = (path: string, value: unknown) => writeFileSync(join(root, path), JSON.stringify(value));
  write("registry/nodejs.json", {
    schemaVersion: "ebb.registry.v2",
    rules: [
      rule("node.a", "pkg:generic/nodejs", "nodejs"),
      rule("node.b", "pkg:generic/nodejs", "nodejs", "https://example.com/t"),
      rule("npm.c", "pkg:npm/left-pad", "npm"),
      rule("unreg", "pkg:generic/linux", "go"),
    ],
  });
  write("registry/container.json", {
    schemaVersion: "ebb.registry.v2",
    rules: [rule("c.1", "pkg:generic/ubuntu", "container"), rule("c.2", "pkg:generic/azure-aks", "container")],
  });
  write("registry/runners.json", {
    schemaVersion: "ebb.registry.v2",
    rules: [rule("r.1", "pkg:generic/amazon-eks", "ci-images"), rule("r.2", "pkg:generic/vendor-x", "other")],
  });
  write("registry/aliases.json", {
    aliases: [{ purl: "pkg:generic/nodejs", canonical: "pkg:github/nodejs/node" }, { purl: "pkg:generic/ubuntu" }],
  });
  write("registry/other.txt", "ignored");
  write("registry/tables/image-variants.json", {
    rows: [{ imagePurl: "pkg:docker/ubuntu", baseOs: { purl: "pkg:generic/ubuntu" } }],
  });
  write("metrics/purl/candidates.json", [
    {
      purl: "pkg:generic/vendor-x",
      canonical: null,
      project: "https://github.com/x/x",
      tags: "https://github.com/x/x/tags",
      checkedAt: "2026-12-01",
      reason: "No registered type.",
    },
  ]);
  git("add", ".");
  git("commit", "-q", "-m", "init");
  return { root, git };
}

const run = (root: string, ...args: string[]) =>
  spawnSync(process.execPath, [script, ...args], { cwd: root, encoding: "utf8" });

test("the audit CLI renders a Markdown report from the working tree", () => {
  const { root } = repository();
  try {
    const result = run(root);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /^# Generic PURL audit/);
    assert.match(result.stdout, /6 generic identities across 7 rule rows\./);
    assert.match(result.stdout, /Source working-tree at/);
    assert.match(result.stdout, /Image variants are reviewed\. 1 generic base OS identities/);
    assert.match(
      result.stdout,
      /\| `pkg:generic\/nodejs` \| nodejs \(2\) \| registered-type \| `pkg:github\/nodejs\/node` \|/,
    );
    assert.match(result.stdout, /`pkg:docker\/ubuntu`/);
    assert.match(result.stdout, /vendor-x.*no-confirmed-type.*No registered type\./);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the audit CLI emits JSON, a summary, migration Markdown and the remaining identities", () => {
  const { root } = repository();
  try {
    const json = JSON.parse(run(root, "--json", "--checked-at", "2026-12-09").stdout);
    assert.equal(json.snapshot.checkedAt, "2026-12-09");
    assert.equal(json.totalRules, 8);
    assert.equal(json.distinctGenericPurls, 6);
    assert.equal(json.reachability.aliasedRules, 2);
    assert.equal(json.reachability.storedRegisteredRules, 1);
    assert.equal(json.classes["proposed-type"].identities, 2);

    const summary = JSON.parse(run(root, "--summary").stdout);
    assert.equal(summary.rows, undefined);
    assert.equal(summary.imageVariants.status, "reviewed");

    const migration = run(root, "--migration-md").stdout;
    assert.match(
      migration,
      /### `pkg:generic\/nodejs`\n\nCanonical PURL `pkg:github\/nodejs\/node`\.\n\n- `node\.a`\n- `node\.b`/,
    );

    const remaining = JSON.parse(run(root, "--remaining").stdout) as { purl: string; reasonClass: string }[];
    assert.deepEqual(
      remaining.map(({ purl, reasonClass }) => [purl, reasonClass]),
      [
        ["pkg:generic/amazon-eks", "managed-service"],
        ["pkg:generic/azure-aks", "managed-service"],
        ["pkg:generic/linux", "operating-system-distribution"],
        ["pkg:generic/ubuntu", "operating-system-distribution"],
        ["pkg:generic/vendor-x", "rejected-repository-candidate"],
      ],
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the audit CLI can read a committed ref and fails clearly on bad input", () => {
  const { root, git } = repository();
  try {
    const head = run(root, "--ref", "HEAD", "--summary");
    assert.equal(head.status, 0, head.stderr);
    const summary = JSON.parse(head.stdout);
    assert.equal(summary.snapshot.source, "git-commit");
    assert.match(summary.snapshot.commit, /^[0-9a-f]{40}$/);
    assert.equal(summary.imageVariants.status, "reviewed");
    assert.equal(summary.distinctGenericPurls, 6);
    assert.match(run(root, "--ref", "HEAD", "--migration-md").stdout, /node\.a/);

    const missing = run(root, "--ref", "no-such-ref");
    assert.equal(missing.status, 1);
    assert.notEqual(missing.stderr, "");

    git("rm", "-q", "-r", "registry", "metrics");
    git("commit", "-q", "-m", "empty");
    const empty = run(root, "--ref", "HEAD");
    assert.equal(empty.status, 1);
    assert.match(empty.stderr, /No registry rules were read/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the audit CLI rejects registry files with a missing rule array", () => {
  const { root } = repository();
  try {
    writeFileSync(join(root, "registry/broken.json"), JSON.stringify({ schemaVersion: "ebb.registry.v2" }));
    const result = run(root);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Missing rule array at registry\/broken\.json/);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("readRepositoryReviews reads a working tree or a committed file and tolerates absence", () => {
  const { root } = repository();
  try {
    assert.equal(readRepositoryReviews(root).length, 1);
    const head = execFileSync("git", ["rev-parse", "HEAD"], { cwd: root, encoding: "utf8" }).trim();
    assert.equal(readRepositoryReviews(root, head)[0]!.purl, "pkg:generic/vendor-x");
    rmSync(join(root, "metrics"), { recursive: true });
    assert.deepEqual(readRepositoryReviews(root), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("migrationMarkdown and remainingIdentities classify reviewed identities and refuse unknown ones", () => {
  assert.equal(migrationMarkdown([]), "");
  const row = (purl: string, ecosystem: string, over: Record<string, unknown> = {}) =>
    ({
      purl,
      ecosystems: [{ ecosystem, rules: 1 }],
      rules: 1,
      class: "no-confirmed-type",
      candidate: null,
      reason: "r",
      references: ["https://example.com/one"],
      sources: [],
      imagePurls: [],
      ...over,
    }) as never;
  const rows = [
    row("pkg:generic/kubernetes/feature-gate/X", "kubernetes"),
    row("pkg:generic/helm-chart/x/y", "helm"),
    row("pkg:generic/kubernetes/Deployment", "kubernetes"),
    row("pkg:generic/linux", "linux"),
    row("pkg:generic/ubuntu", "container"),
    row("pkg:generic/dockerfile", "container"),
    row("pkg:generic/android/targetSdk", "android"),
    row("pkg:generic/xcode", "apple"),
    row("pkg:generic/aliased", "x"),
    row("pkg:generic/svc", "x", {
      class: "proposed-type",
      references: ["https://example.com/one", "https://github.com/package-url/purl-spec/discussions/878"],
    }),
  ];
  const result = remainingIdentities(rows, new Set(["pkg:generic/aliased"]));
  assert.deepEqual(
    result.map(({ purl, reasonClass }) => [purl.slice("pkg:generic/".length), reasonClass]),
    [
      ["kubernetes/feature-gate/X", "feature-or-setting"],
      ["helm-chart/x/y", "helm-chart"],
      ["kubernetes/Deployment", "kubernetes-api-kind"],
      ["linux", "operating-system-distribution"],
      ["ubuntu", "operating-system-distribution"],
      ["dockerfile", "feature-or-setting"],
      ["android/targetSdk", "feature-or-setting"],
      ["xcode", "rejected-repository-candidate"],
      ["svc", "managed-service"],
    ],
  );
  assert.equal(result.at(-1)!.references.length, 2);
  assert.throws(
    () => remainingIdentities([row("pkg:generic/mystery", "x")], new Set()),
    /No remaining-identity reason was reviewed for pkg:generic\/mystery/,
  );
});
