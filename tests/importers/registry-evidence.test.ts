import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import type { RegistryV2, RegistryV2Rule } from "../../src/registry.js";
import { REGISTRIES_REST_PATH } from "../../tools/coverage/registries-rest.js";
import { registrationUrl } from "../../tools/importers/nuget-deprecation.js";
import { recordingContext, writeRecording } from "../../tools/importers/recording.js";
import type { DraftRegistry } from "../../tools/importers/types.js";
import { saveGateEvidence } from "../../tools/rule-checks/machine/recording.js";
import { vendorArchiveName } from "../../tools/rule-checks/machine/vendor-feed.js";
import { prepareRegistryEvidence } from "../../tools/safety/registry-evidence.js";

const day = "2026-12-09";
const importer = "rust-2";
const crates = (name: string) => `https://crates.io/api/v1/crates/${name}`;

function rule(id: string, purl: string, sourceUrl: string, patch: Partial<RegistryV2Rule> = {}): RegistryV2Rule {
  return {
    id,
    ecosystem: "rust",
    purl,
    vers: "vers:semver/<2.0.0",
    event: "deprecated",
    title: `${id} is deprecated`,
    summary: "The registry marks the package as deprecated.",
    severity: "medium",
    sources: [{ title: "Registry", url: sourceUrl, accessedAt: day }],
    provenance: { observedAt: day, method: "importer" },
    ...patch,
  } as RegistryV2Rule;
}

async function workspace(ecosystem = "rust") {
  const temp = await mkdtemp(join(tmpdir(), "ebb-registry-evidence2-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: temp, encoding: "utf8" }).trim();
  git("init", "--quiet");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "--quiet", "--allow-empty", "-m", "base");
  await mkdir(join(temp, "cases"));
  await writeFile(join(temp, "cases", `${ecosystem}.json`), '{"cases":[]}');
  return { temp, git };
}

async function record(temp: string, name: string, bodies: Record<string, string>, failures: string[] = []) {
  const recorder = recordingContext({
    now: new Date(day),
    async fetchText(url) {
      const body = bodies[url];
      if (body === undefined) throw new Error(`HTTP 404 ${url}`);
      return body;
    },
  });
  for (const url of [...Object.keys(bodies), ...failures]) await recorder.context.fetchText(url).catch(() => undefined);
  await writeRecording(join(temp, "registry-evidence.json"), recorder.recording(name));
}

const draft = (rules: RegistryV2Rule[], name = importer): DraftRegistry => ({
  importer: name,
  ecosystem: "rust",
  observedAt: day,
  rules,
  notes: [],
});

test("a synthetic or mismatched recording is rejected before any rule is read", async () => {
  const { temp } = await workspace();
  try {
    await record(temp, importer, { [crates("a")]: "{}" });
    await assert.rejects(
      prepareRegistryEvidence(temp, temp, draft([], "go-2"), [], day),
      /Unexpected registry evidence/u,
    );
    await assert.rejects(
      prepareRegistryEvidence(temp, temp, { ...draft([]), observedAt: "2020-01-01" }, [], day),
      /Unexpected registry evidence/u,
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("registry evidence is gathered per rule, archived, turned into cases and saved with coverage", async () => {
  const { temp, git } = await workspace();
  try {
    const cratesDoc = JSON.stringify({ versions: [{ num: "0.5.0" }, { num: "1.0.0" }, { num: "3.0.0" }] });
    const composerUrl = "https://repo.packagist.org/p2/acme/widget.json";
    const composerDoc = JSON.stringify({ packages: { "acme/widget": [{ version: "1.2.0" }, {}] } });
    const modUrl = "https://proxy.golang.org/example.com/!mod/@v/v1.0.0.mod";
    const modDoc = "module example.com/Mod\n\nretract [v1.0.0, v1.1.0] // broken\n";
    const latestUrl = "https://proxy.golang.org/example.com/successor/@latest";
    const nugetSource = registrationUrl("Foo");
    const nugetDoc = JSON.stringify({
      items: [{ items: [{ catalogEntry: { version: "1.0.0" } }, { catalogEntry: { version: "2.5.0" } }] }],
    });
    const nugetSuccessor = registrationUrl("Bar");
    const nugetSuccessorDoc = JSON.stringify({ items: [{ items: [{ catalogEntry: { version: "1.0.0" } }] }] });
    const bodies: Record<string, string> = {
      [crates("foo")]: cratesDoc,
      [crates("locked")]: cratesDoc,
      [crates("other")]: cratesDoc,
      [composerUrl]: composerDoc,
      [modUrl]: modDoc,
      [latestUrl]: '{"Version":"v2.0.0"}',
      [nugetSource]: nugetDoc,
      [nugetSuccessor]: nugetSuccessorDoc,
      "https://example.test/plain": "plain",
    };
    await record(temp, importer, bodies, ["http://127.0.0.1:9/unreachable"]);

    // A checked-in claim that cites the locked crate keeps its previous capture protected.
    await saveGateEvidence(temp, {
      captures: [
        { url: crates("locked"), sha256: "e".repeat(64), at: "2026-01-01", body: "{}" },
        {
          url: "https://raw.githubusercontent.com/velella-sh/ebb/" + "a".repeat(40) + "/old",
          sha256: "f".repeat(64),
          at: "2026-01-01",
          body: "old",
        },
      ],
      claims: { "rust.crate.locked.deprecated": [{ url: crates("locked"), sha256: "e".repeat(64), pointer: "/x" }] },
    });

    const cargo = rule("rust.crate.foo.deprecated", "pkg:cargo/foo", crates("foo"));
    const locked = rule("rust.crate.locked.deprecated", "pkg:cargo/locked", crates("locked"));
    const unreachable = rule("rust.crate.gone.deprecated", "pkg:cargo/gone", "http://127.0.0.1:9/unreachable");
    const successorLink = rule("rust.crate.other.deprecated", "pkg:cargo/other", crates("other"), {
      replacements: [{ purl: "pkg:golang/example.com/successor", name: "successor", kind: "successor" }],
    });
    const composer = rule("php.package.widget.deprecated", "pkg:composer/acme/widget", composerUrl, {
      vers: "vers:semver/>=1.0.0|<1.5.0",
    });
    const golang = rule("go.module.mod.retracted", "pkg:golang/example.com/Mod", modUrl, {
      vers: "vers:golang/>=v1.0.0|<=v1.1.0",
    });
    const nuget = rule("dotnet.package.foo.deprecated", "pkg:nuget/Foo", nugetSource, {
      vers: "vers:nuget/<2.0.0",
      replacements: [{ purl: "pkg:nuget/Bar", name: "Bar", kind: "successor" }],
    });
    const plain = rule("other.plain.deprecated", "pkg:generic/plain", "https://example.test/plain");
    const rules = [cargo, locked, unreachable, successorLink, composer, golang, nuget, plain];
    const ids = rules.map(({ id }) => id);
    const prepared = await prepareRegistryEvidence(temp, temp, draft(rules), [...ids, "not.in.draft"], day);

    assert.deepEqual(Object.keys(prepared.failed).sort(), [
      "rust.crate.gone.deprecated",
      "rust.crate.locked.deprecated",
    ]);
    assert.ok(prepared.failed["rust.crate.gone.deprecated"]?.["source-reachable"]);
    assert.match(
      prepared.failed["rust.crate.locked.deprecated"]!["claim-on-source"]!,
      /previous capture of https:\/\/crates\.io/u,
    );
    const okIds = ids.filter((id) => !(id in prepared.failed));
    assert.deepEqual(
      prepared.drafts.rules.map(({ id }) => id),
      okIds,
    );
    assert.ok(prepared.drafts.rules.every(({ sources }) => sources.every(({ archivedAt }) => archivedAt === day)));

    const archived = prepared.drafts.rules.find(({ id }) => id === cargo.id)!.sources[0]!;
    const [, revision, path] =
      /\/([a-f0-9]{40})\/(importer-evidence\/registries-rest\/2026-12-09\/[a-f0-9]{64})$/u.exec(archived.archiveUrl!)!;
    assert.equal(git("show", `${revision}:${path}`), cratesDoc);
    assert.equal(git("rev-parse", `${revision}^`), git("rev-parse", "HEAD"));
    assert.ok(prepared.validation.evidence.captures.some(({ url }) => url === archived.archiveUrl));
    assert.ok(prepared.validation.evidence.claims[cargo.id]);

    // Generated cases pick a matching and a non-matching version for every prepared rule, per registry.
    const casePath = join(temp, "cases/rust.json");
    const generated = await prepared.validation.withCases(prepared.drafts.rules, async () =>
      JSON.parse(await readFile(casePath, "utf8")),
    );
    const casesFor = (purl: string) =>
      generated.cases.filter((entry: { purl: string }) => entry.purl === purl) as {
        version: string;
        rules: string[];
      }[];
    assert.deepEqual(
      casesFor("pkg:cargo/foo").map(({ version, rules }) => [version, rules.length]),
      [
        ["0.5.0", 1],
        ["3.0.0", 0],
      ],
    );
    assert.ok(
      casesFor("pkg:composer/acme/widget").some(({ version, rules }) => version === "1.2.0" && rules.length === 1),
    );
    assert.ok(casesFor("pkg:golang/example.com/Mod").some(({ version }) => version === "v1.0.0"));
    assert.ok(
      casesFor("pkg:golang/example.com/Mod").some(({ version, rules }) => version === "v0.0.0" && !rules.length),
    );
    assert.ok(casesFor("pkg:nuget/Foo").some(({ version, rules }) => version === "1.0.0" && rules.length === 1));
    assert.equal(await readFile(casePath, "utf8"), '{"cases":[]}');
    await assert.rejects(
      prepared.validation.withCases(prepared.drafts.rules, async () => {
        throw new Error("boom");
      }),
      /boom/u,
    );
    assert.equal(await readFile(casePath, "utf8"), '{"cases":[]}');

    // save() without a coverage report writes evidence, cases and the archive head only.
    const registry = { schemaVersion: "ebb.registry.v2", ecosystem: "rust", rules: [] } as unknown as RegistryV2;
    await prepared.save(registry, prepared.drafts.rules, [cargo.id]);
    const stored = JSON.parse(await readFile(join(temp, "tools/rule-checks/evidence.json"), "utf8"));
    assert.ok(stored.claims[cargo.id]);
    assert.ok(JSON.parse(await readFile(casePath, "utf8")).cases.length > 0);
    assert.equal((await readFile(join(temp, "archive-head"), "utf8")).trim(), revision);

    // With a coverage report present, its per-registry numbers follow the saved rules.
    await mkdir(join(temp, "metrics/coverage"), { recursive: true });
    const measurement = { source: "s", checked: 1, scope: "x", candidatePurls: ["pkg:cargo/foo"] };
    await writeFile(
      join(temp, REGISTRIES_REST_PATH),
      JSON.stringify({
        observedAt: day,
        measurements: {
          dotnet: { ...measurement, candidatePurls: [] },
          php: { ...measurement, candidatePurls: [] },
          go: { ...measurement, candidatePurls: [] },
          rust: measurement,
        },
        coverage: {},
        packedChecks: [],
      }),
    );
    await prepared.save(registry, prepared.drafts.rules, [cargo.id]);
    const coverage = JSON.parse(await readFile(join(temp, REGISTRIES_REST_PATH), "utf8"));
    assert.deepEqual(coverage.coverage.rust, { rules: 1, candidates: 1, covered: 1, percent: 100 });
    assert.equal(coverage.coverage.php.percent, null);

    // Any other read failure of the coverage report is not swallowed.
    await writeFile(join(temp, REGISTRIES_REST_PATH), "{not json");
    await assert.rejects(prepared.save(registry, prepared.drafts.rules, [cargo.id]), SyntaxError);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("the Cargo sparse index inventory keeps only canonical lines for the rule's crate", async () => {
  const { temp } = await workspace();
  try {
    const url = "https://index.crates.io/by/te/bytes";
    const body = [
      JSON.stringify({ name: "bytes", vers: "1.0.0", cksum: "a".repeat(64), yanked: false }),
      JSON.stringify({ name: "bytes", vers: "v1.5.0", cksum: "a".repeat(64), yanked: true }),
      JSON.stringify({ name: "other", vers: "2.0.0", cksum: "a".repeat(64), yanked: false }),
      "null",
    ].join("\n");
    await record(temp, importer, { [url]: body });
    const item = rule("rust.crate.bytes.yanked", "pkg:cargo/bytes", url, {
      event: "removed",
      vers: "vers:cargo/1.0.0",
    });
    const prepared = await prepareRegistryEvidence(temp, temp, draft([item]), [item.id], day);
    assert.deepEqual(prepared.failed, {});
    const casePath = join(temp, "cases/rust.json");
    const generated = (await prepared.validation.withCases(prepared.drafts.rules, async () =>
      JSON.parse(await readFile(casePath, "utf8")),
    )) as { cases: { purl: string; version: string; rules: string[] }[] };
    assert.deepEqual(
      generated.cases
        .filter(({ purl }) => purl === "pkg:cargo/bytes")
        .map(({ version, rules }) => [version, rules.length]),
      [
        ["1.0.0", 1],
        ["0.0.0", 0],
      ],
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("vendor feeds archive under their own path, keep their versions and skip claims and coverage", async () => {
  const { temp } = await workspace();
  try {
    const url = "https://example.test/vendor-feed";
    await record(temp, "distro-debian", { [url]: "feed body" });
    const feed = rule("debian.release.old.end-of-life", "pkg:generic/debian", url, {
      vers: "vers:semver/>=1.0.0|<=2.0.0",
      event: "end-of-life",
      deadline: "2026-01-01",
    });
    const prepared = await prepareRegistryEvidence(temp, temp, draft([feed], "distro-debian"), [feed.id], day);
    assert.deepEqual(prepared.failed, {});
    const archive = prepared.drafts.rules[0]!.sources[0]!;
    const digest = prepared.validation.evidence.captures.find(({ url: u }) => u === archive.archiveUrl)!.sha256;
    assert.ok(archive.archiveUrl!.endsWith(`/importer-evidence/vendor-feeds/${day}/${vendorArchiveName(url, digest)}`));
    assert.equal(prepared.validation.evidence.claims[feed.id], undefined);
    await prepared.save(
      { schemaVersion: "ebb.registry.v2", ecosystem: "rust", rules: [] } as unknown as RegistryV2,
      prepared.drafts.rules,
      [feed.id],
    );
    assert.match(await readFile(join(temp, "archive-head"), "utf8"), /^[a-f0-9]{40}\n$/u);
    await assert.rejects(readFile(join(temp, REGISTRIES_REST_PATH)), { code: "ENOENT" });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("an unsafe archive repository name is rejected and nothing is archived without prepared rules", async () => {
  const { temp } = await workspace();
  const previous = process.env.GITHUB_REPOSITORY;
  try {
    await record(temp, importer, { [crates("a")]: "{}" });
    process.env.GITHUB_REPOSITORY = "bad repo";
    await assert.rejects(
      prepareRegistryEvidence(temp, temp, draft([]), [], day),
      /Invalid registry archive repository/u,
    );
    delete process.env.GITHUB_REPOSITORY;
    const prepared = await prepareRegistryEvidence(temp, temp, draft([]), [], day);
    assert.deepEqual(prepared.drafts.rules, []);
    assert.deepEqual(prepared.validation.evidence, { captures: [], claims: {} });
  } finally {
    if (previous === undefined) delete process.env.GITHUB_REPOSITORY;
    else process.env.GITHUB_REPOSITORY = previous;
    await rm(temp, { recursive: true, force: true });
  }
});

test("an anchored response is replaced only while the claims resting on it still hold", async () => {
  const url = "https://registry.npmjs.org/widget";
  const body = (flag?: string) =>
    JSON.stringify({ name: "widget", versions: { "1.0.0": flag ? { deprecated: flag } : {} } });
  const npm = (id: string) => rule(id, "pkg:npm/widget", url, { ecosystem: "npm", vers: "vers:npm/1.0.0" });
  const owner: RegistryV2Rule = {
    ...npm("npm.package.widget.deprecated"),
    // Only a registry file that validates is read.
    provenance: { observedAt: day, reviewedAt: day, reviewer: "test", method: "imported" },
  };
  for (const [flag, blocked] of [
    ["use another", false],
    [undefined, true],
  ] as const) {
    const { temp } = await workspace("npm");
    try {
      await mkdir(join(temp, "registry"));
      await writeFile(
        join(temp, "registry", "npm.json"),
        JSON.stringify({ ...JSON.parse(await readFile("registry/npm.json", "utf8")), rules: [owner] }),
      );
      await saveGateEvidence(temp, {
        captures: [{ url, sha256: "e".repeat(64), at: "2026-01-01", body: body("old") }],
        claims: { [owner.id]: [{ url, sha256: "e".repeat(64), pointer: "/versions/1.0.0/deprecated" }] },
      });
      await record(temp, importer, { [url]: body(flag) });
      const next = npm("npm.package.widget.support-policy");
      const prepared = await prepareRegistryEvidence(
        temp,
        temp,
        { ...draft([next]), ecosystem: "npm" },
        [next.id],
        day,
      );
      assert.equal(next.id in prepared.failed, blocked);
      if (!blocked) assert.notEqual(prepared.validation.evidence.claims[owner.id]![0]!.sha256, "e".repeat(64));
    } finally {
      await rm(temp, { recursive: true, force: true });
    }
  }
});

test("a file cited at a commit keeps its raw address and is recorded under both", async () => {
  const { temp } = await workspace();
  try {
    const commit = "b".repeat(40);
    const page = `https://github.com/o/r/blob/${commit}/gate.md`;
    const raw = `https://raw.githubusercontent.com/o/r/${commit}/gate.md`;
    await record(temp, importer, { [raw]: "---\ntitle: Gate\n---\n" });
    await saveGateEvidence(temp, { captures: [], claims: {} });
    const source = { title: "Gate", url: page, accessedAt: day, archiveUrl: raw, archivedAt: day };
    const input = rule("rust.crate.pinned.deprecated", "pkg:cargo/pinned", page, { sources: [source] });
    const prepared = await prepareRegistryEvidence(temp, temp, draft([input]), [input.id], day);
    assert.deepEqual(prepared.failed, {});
    assert.equal(prepared.drafts.rules[0]!.sources[0]!.archiveUrl, raw);
    const urls = prepared.validation.evidence.captures.map(({ url }) => url);
    assert.ok(urls.includes(page) && urls.includes(raw));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("a GitHub changelog page is read where it redirects to and recorded under the cited address", async (t) => {
  const { temp } = await workspace();
  try {
    const page = "https://github.blog/changelog/2024-01-01-gone/";
    const asked: string[] = [];
    t.mock.method(globalThis, "fetch", async (url: string | URL) => {
      asked.push(String(url));
      return new Response("Gone is deprecated.");
    });
    await record(temp, importer, {});
    await saveGateEvidence(temp, { captures: [], claims: {} });
    const input = rule("rust.crate.moved.deprecated", "pkg:cargo/moved", page);
    const prepared = await prepareRegistryEvidence(temp, temp, draft([input]), [input.id], day);
    assert.ok(asked.includes("https://blog.github.com/changelog/2024-01-01-gone/") && !asked.includes(page));
    assert.ok(prepared.validation.evidence.captures.some(({ url }) => url === page));
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("cases take versions from an inventory the rule does not cite", async () => {
  const { temp } = await workspace("python");
  try {
    const page = "https://pypi.org/project/gone/";
    const index = "https://pypi.org/simple/gone/";
    await record(temp, importer, {
      [page]: "<html></html>",
      [index]: JSON.stringify({ name: "gone", files: [{ filename: "gone-1.0.0.tar.gz" }] }),
    });
    await saveGateEvidence(temp, { captures: [], claims: {} });
    const input = rule("python.package.gone.deprecated", "pkg:pypi/gone", page, {
      ecosystem: "python",
      vers: "vers:pypi/*",
    });
    const prepared = await prepareRegistryEvidence(
      temp,
      temp,
      { ...draft([input]), ecosystem: "python" },
      [input.id],
      day,
    );
    assert.deepEqual(prepared.failed, {});
    const cases = await prepared.validation.withCases(prepared.drafts.rules, () =>
      readFile(join(temp, "cases", "python.json"), "utf8"),
    );
    assert.match(cases, /"version": "1\.0\.0"/u);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
