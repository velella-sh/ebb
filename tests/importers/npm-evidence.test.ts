import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile, cp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { test } from "node:test";
import { npmSelectionImporter } from "../../tools/importers/npm-versions.js";
import { recordingContext, writeRecording } from "../../tools/importers/recording.js";
import { promoteDrafts } from "../../tools/importers/promote.js";
import { runImporter } from "../../tools/importers/run.js";
import { ImporterError, type DraftRegistry } from "../../tools/importers/types.js";
import { prepareNpmEvidence, archiveCommit } from "../../tools/safety/npm-evidence.js";
import { type RegistryV2, type RegistryV2Rule } from "../../src/registry.js";
import { packageMetadataUrl, registryUrl } from "../../tools/importers/npm.js";
import { saveGateEvidence } from "../../tools/rule-checks/machine/recording.js";

test("the promotion pipeline verifies one bounded npm draft against its capture, archive and cases", async () => {
  const temp = await mkdtemp(join(tmpdir(), "ebb-npm-evidence-"));
  const day = "2026-12-09";
  const git = (...args: string[]) => execFileSync("git", args, { cwd: temp, encoding: "utf8" }).trim();
  try {
    git("init", "--quiet");
    git(
      "-c",
      "user.name=Test",
      "-c",
      "user.email=test@example.com",
      "commit",
      "--quiet",
      "--allow-empty",
      "-m",
      "base",
    );
    await mkdir(join(temp, "cases"));
    await writeFile(join(temp, "cases/npm.json"), '{"cases":[]}');
    const recorder = recordingContext({
      now: new Date(day),
      async fetchText(url) {
        const name = new URL(url).pathname.slice(1);
        if (!["example", "dated"].includes(name)) throw new ImporterError("HTTP 404");
        const deprecated = name === "dated" ? "Deprecated in March 2025." : "Unsupported";
        return JSON.stringify({
          url,
          upstreamSha256: "a".repeat(64),
          name,
          "dist-tags": { latest: "2.0.0" },
          versions: { "1.0.0": {}, "2.0.0": { deprecated } },
        });
      },
    });
    const drafts = await runImporter(npmSelectionImporter("latest", ["example", "dated"]), recorder.context);
    const id = "npm.package.example.deprecated";
    const datedId = "npm.package.dated.deprecated";
    await writeRecording(join(temp, "registry-evidence.json"), recorder.recording(drafts.importer));
    const registry = { schemaVersion: "ebb.registry.v2", ecosystem: "npm", rules: [] } as const;
    const prepared = await prepareNpmEvidence(temp, temp, drafts, [id, datedId], day, { ...registry, rules: [] });
    assert.ok(prepared.failed[datedId]?.["deadline-evidence"]);
    assert.ok(!prepared.drafts.rules.some((rule) => rule.id === datedId));
    const result = await promoteDrafts(
      temp,
      { ...registry, rules: [] },
      prepared.drafts,
      [id],
      day,
      [],
      prepared.validation,
    );
    assert.deepEqual(result.failed, {});
    assert.deepEqual(result.promoted, [id]);
    assert.deepEqual(result.registry.rules[0]?.noDeadline, {
      reason: "vendor-gives-no-date",
      source: "https://registry.npmjs.org/example",
      checkedAt: day,
    });
    const reference = result.registry.rules[0]?.sources[0]?.archiveUrl;
    assert.ok(reference);
    const [, rev, path] = /\/([a-f0-9]{40})\/(importer-evidence\/npm-full\/.+)$/u.exec(reference)!;
    assert.equal(git("rev-parse", `${rev}^`), git("rev-parse", "HEAD"));
    assert.deepEqual(JSON.parse(git("show", `${rev}:${path}`)).versions, {
      "1.0.0": {},
      "2.0.0": { deprecated: "Unsupported" },
    });
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

const day = "2026-12-09";
const emptyRegistry: RegistryV2 = { schemaVersion: "ebb.registry.v2", ecosystem: "npm", rules: [] } as RegistryV2;

function packument(name: string, extra: Record<string, unknown> = {}) {
  return JSON.stringify({
    url: packageMetadataUrl(name),
    upstreamSha256: "b".repeat(64),
    name,
    modified: "2026-12-01T00:00:00.000Z",
    "dist-tags": { latest: "2.0.0" },
    versions: { "1.0.0": {}, "2.0.0": { deprecated: "Unsupported" }, "not-semver": {} },
    ...extra,
  });
}

async function workspace() {
  const temp = await mkdtemp(join(tmpdir(), "ebb-npm-evidence2-"));
  const git = (...args: string[]) => execFileSync("git", args, { cwd: temp, encoding: "utf8" }).trim();
  git("init", "--quiet");
  git("-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "--quiet", "--allow-empty", "-m", "base");
  await mkdir(join(temp, "cases"));
  await writeFile(join(temp, "cases/npm.json"), '{"cases":[]}');
  return { temp, git };
}

async function seed() {
  const documents: Record<string, string> = {
    example: packument("example"),
    wrongurl: packument("wrongurl", { url: "https://registry.npmjs.org/elsewhere" }),
    nohash: packument("nohash", { upstreamSha256: "xyz" }),
    noversions: packument("noversions", { versions: undefined }),
    shared: packument("shared"),
    incumbent: packument("incumbent"),
    successor: packument("successor"),
    other: JSON.stringify({ name: "other" }),
  };
  const recorder = recordingContext({
    now: new Date(day),
    async fetchText(url) {
      const name = new URL(url).pathname.slice(1);
      return (
        documents[name] ?? packument(decodeURIComponent(name)).replace(/"url":"[^"]*"/u, `"url":${JSON.stringify(url)}`)
      );
    },
  });
  const drafts = await runImporter(npmSelectionImporter("latest", ["example"]), recorder.context);
  const base = drafts.rules.find(({ id }) => id === "npm.package.example.deprecated")!;
  const variant = (name: string, patch: Partial<RegistryV2Rule> = {}): RegistryV2Rule => ({
    ...base,
    id: `npm.package.${name}.deprecated`,
    purl: `pkg:npm/${name}`,
    sources: [{ ...base.sources[0]!, url: packageMetadataUrl(name) }],
    ...patch,
  });
  for (const name of Object.keys(documents)) await recorder.context.fetchText(packageMetadataUrl(name));
  await recorder.context.fetchText(registryUrl("other"));
  await recorder.context.fetchText(registryUrl("fresh"));
  return { drafts, base, variant, recording: recorder.recording(drafts.importer) };
}

test("prepareNpmEvidence accepts a raw recorded npm packument", async () => {
  const { temp } = await workspace();
  try {
    const raw = JSON.stringify({
      name: "raw",
      modified: "2026-12-01T00:00:00.000Z",
      "dist-tags": { latest: "2.0.0" },
      versions: { "1.0.0": {}, "2.0.0": { deprecated: "Unsupported" } },
    });
    const recorder = recordingContext({
      now: new Date(day),
      async fetchText(url) {
        if (!url.endsWith("/raw")) throw new ImporterError("HTTP 404");
        return raw;
      },
    });
    const drafts = await runImporter(npmSelectionImporter("latest", ["raw"]), recorder.context);
    await writeRecording(join(temp, "registry-evidence.json"), recorder.recording(drafts.importer));
    const id = "npm.package.raw.deprecated";
    const prepared = await prepareNpmEvidence(temp, temp, drafts, [id], day, emptyRegistry);
    assert.deepEqual(prepared.failed, {});
    const rule = prepared.drafts.rules.find(({ id: ruleId }) => ruleId === id);
    assert.ok(rule?.sources[0]?.archiveUrl);
    assert.ok(prepared.validation.evidence.claims[id]?.length);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("prepareNpmEvidence rejects a synthetic or mismatched recording", async () => {
  const { temp } = await workspace();
  try {
    const { drafts, recording } = await seed();
    await writeRecording(join(temp, "registry-evidence.json"), { ...recording, synthetic: true });
    await assert.rejects(
      prepareNpmEvidence(temp, temp, drafts, ["npm.package.example.deprecated"], day, emptyRegistry),
      /Unexpected npm evidence recording/u,
    );
    await writeRecording(join(temp, "registry-evidence.json"), recording);
    await assert.rejects(
      prepareNpmEvidence(temp, temp, { ...drafts, observedAt: "2020-01-01" }, [], day, emptyRegistry),
      /Unexpected npm evidence recording/u,
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("prepareNpmEvidence reports each gate failure and prepares the valid rules", async () => {
  const { temp, git } = await workspace();
  try {
    const { drafts, variant, recording } = await seed();
    await writeRecording(join(temp, "registry-evidence.json"), recording);

    const noSuccessor = variant("nosuccessor");
    delete (noSuccessor as { replacements?: unknown }).replacements;
    delete (noSuccessor as { noSuccessor?: unknown }).noSuccessor;
    const missing = variant("missing");
    const wrongUrl = variant("wrongurl");
    const noHash = variant("nohash");
    const noVersions = variant("noversions");
    const shared = variant("shared");
    const withSuccessor = variant("successor", {
      replacements: [{ purl: "pkg:npm/other", name: "other", kind: "successor" }],
    });
    const good = variant("example", {
      deadline: "2026-01-01",
      replacements: [{ purl: "pkg:npm/fresh", name: "fresh", kind: "successor" }],
    });
    const incumbent = variant("incumbent");

    // A recorded claim from another rule still points at an older capture of the shared packument.
    await saveGateEvidence(temp, {
      captures: [{ url: packageMetadataUrl("shared"), sha256: "c".repeat(64), at: "2026-01-01", body: "{}" }],
      claims: {
        "npm.package.owner.deprecated": [
          { url: packageMetadataUrl("shared"), sha256: "c".repeat(64), pointer: "/versions" },
        ],
        "npm.package.sibling.deprecated": [{ url: registryUrl("other"), sha256: "d".repeat(64), pointer: "/x" }],
      },
    });

    const input: DraftRegistry = {
      ...drafts,
      rules: [noSuccessor, missing, wrongUrl, noHash, noVersions, shared, withSuccessor, good, incumbent],
    };
    const ids = input.rules.map(({ id }) => id);
    const incumbentRegistry = { ...emptyRegistry, rules: [{ ...incumbent, deadline: "2025-01-01" }] };
    const prepared = await prepareNpmEvidence(temp, temp, input, ids, day, incumbentRegistry);

    assert.deepEqual(
      Object.keys(prepared.failed).sort(),
      [
        "npm.package.missing.deprecated",
        "npm.package.noversions.deprecated",
        "npm.package.nohash.deprecated",
        "npm.package.nosuccessor.deprecated",
        "npm.package.shared.deprecated",
        "npm.package.wrongurl.deprecated",
      ].sort(),
    );
    assert.ok(prepared.failed["npm.package.nosuccessor.deprecated"]?.["successor-valid"]);
    assert.match(prepared.failed["npm.package.missing.deprecated"]!["claim-on-source"]!, /No captured npm packument/u);
    assert.match(prepared.failed["npm.package.wrongurl.deprecated"]!["claim-on-source"]!, /Invalid compact/u);
    assert.match(prepared.failed["npm.package.shared.deprecated"]!["claim-on-source"]!, /previous capture/u);

    const rules = new Map(prepared.drafts.rules.map((rule) => [rule.id, rule]));
    assert.deepEqual(
      [...rules.keys()].sort(),
      ["npm.package.incumbent.deprecated", "npm.package.example.deprecated", "npm.package.successor.deprecated"].sort(),
    );
    const prepGood = rules.get("npm.package.example.deprecated")!;
    assert.equal(prepGood.noDeadline, undefined);
    assert.equal(prepGood.sources[0]?.archivedAt, day);
    assert.match(
      prepGood.sources[0]!.archiveUrl!,
      /^https:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[a-f0-9]{40}\/importer-evidence\/npm-full\/2026-12-09\/[a-f0-9]{64}\.json$/u,
    );
    // The incumbent already carries a deadline, so no date evidence is invented.
    assert.equal(rules.get("npm.package.incumbent.deprecated")?.noDeadline, undefined);

    const evidence = prepared.validation.evidence;
    assert.ok(evidence.captures.some(({ url }) => url === registryUrl("fresh")));
    // A URL that already backs another rule's claim is not recaptured.
    assert.ok(!evidence.captures.some(({ url }) => url === registryUrl("other")));
    assert.ok(evidence.claims["npm.package.example.deprecated"]);
    assert.ok(evidence.claims["npm.package.owner.deprecated"]);
    assert.ok(evidence.captures.some(({ url }) => url === prepGood.sources[0]!.archiveUrl));

    // withCases swaps in generated cases for the duration of the callback, then restores the original.
    const casePath = join(temp, "cases/npm.json");
    const seen = await prepared.validation.withCases(prepared.drafts.rules, async () =>
      JSON.parse(await readFile(casePath, "utf8")),
    );
    assert.ok(seen.cases.length >= 2);
    assert.ok(seen.cases.every((entry: { rules: string[]; version: string }) => Array.isArray(entry.rules)));
    assert.equal(await readFile(casePath, "utf8"), '{"cases":[]}');
    await assert.rejects(
      prepared.validation.withCases(prepared.drafts.rules, async () => {
        throw new Error("boom");
      }),
      /boom/u,
    );
    assert.equal(await readFile(casePath, "utf8"), '{"cases":[]}');

    // save() records evidence, cases, coverage and the archive head.
    for (const file of ["metrics/coverage/npm-full.json", "tools/importers/selection/npm-top.json"]) {
      await mkdir(dirname(join(temp, file)), { recursive: true });
      await cp(file, join(temp, file));
    }
    await prepared.save(emptyRegistry, prepared.drafts.rules, ["npm.package.example.deprecated"]);
    const savedCases = JSON.parse(await readFile(casePath, "utf8"));
    assert.ok(
      savedCases.cases.some((entry: { rules: string[] }) => entry.rules.includes("npm.package.example.deprecated")),
    );
    const stored = JSON.parse(await readFile(join(temp, "tools/rule-checks/evidence.json"), "utf8"));
    assert.ok(stored.claims["npm.package.example.deprecated"]);
    const head = (await readFile(join(temp, "archive-head"), "utf8")).trim();
    assert.match(head, /^[a-f0-9]{40}$/u);
    assert.equal(git("rev-parse", `${head}^`), git("rev-parse", "HEAD"));
    assert.ok(JSON.parse(await readFile(join(temp, "metrics/coverage/npm-full.json"), "utf8")).registry);
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});

test("prepareNpmEvidence refuses an unsafe archive repository name", async () => {
  const { temp } = await workspace();
  const previous = process.env.GITHUB_REPOSITORY;
  try {
    const { drafts, recording } = await seed();
    await writeRecording(join(temp, "registry-evidence.json"), recording);
    process.env.GITHUB_REPOSITORY = "not a repo";
    await assert.rejects(
      prepareNpmEvidence(temp, temp, drafts, [], day, emptyRegistry),
      /Invalid npm archive repository/u,
    );
  } finally {
    if (previous === undefined) delete process.env.GITHUB_REPOSITORY;
    else process.env.GITHUB_REPOSITORY = previous;
    await rm(temp, { recursive: true, force: true });
  }
});

test("archiveCommit writes one commit on top of HEAD that holds every file and leaves no temp index", async () => {
  const { temp, git } = await workspace();
  try {
    const sha = await archiveCommit(
      temp,
      temp,
      new Map([
        ["a/b.txt", "one\n"],
        ["c.txt", "two\n"],
      ]),
    );
    assert.equal(git("rev-parse", `${sha}^`), git("rev-parse", "HEAD"));
    assert.equal(git("show", `${sha}:a/b.txt`), "one");
    assert.equal(git("show", `${sha}:c.txt`), "two");
    assert.equal(git("log", "-1", "--format=%an", sha), "github-actions[bot]");
    const { readdir } = await import("node:fs/promises");
    assert.deepEqual(
      (await readdir(temp)).filter((name) => name.startsWith("archive-")),
      [],
    );
  } finally {
    await rm(temp, { recursive: true, force: true });
  }
});
