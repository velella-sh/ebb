import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { selectRepositories, type SelectionSnapshot } from "../../tools/repo-scan/select.js";
import { spawnSync } from "node:child_process";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const dir = "tools/repo-scan/";
const snapshot = JSON.parse(readFileSync(`${dir}search.json`, "utf8")) as SelectionSnapshot;

test("replays the recorded GitHub response to all 50 exact repository pins", () => {
  const pins = selectRepositories(snapshot);
  assert.equal(pins.length, 50);
  assert.equal(new Set(pins.map((pin) => pin.repository)).size, 50);
  for (const group of ["npm", "pypi", "go", "jvm", "docker"]) {
    assert.equal(pins.filter((pin) => pin.manifestType === group).length, 10);
  }
  assert.equal(`${JSON.stringify(pins, null, 2)}\n`, readFileSync(`${dir}repos.json`, "utf8"));
});

test("rejects ineligible repositories before consulting their pinned tree", () => {
  const [page] = snapshot.pages;
  assert.ok(page);
  const template = page.repositories[0];
  assert.ok(template);
  const excluded = [
    { full_name: "owner/archived", archived: true },
    { full_name: "owner/fork", fork: true },
    { full_name: "owner/private", private: true },
    { full_name: "owner/mirror", mirror_url: "https://example.test/original" },
    { full_name: "owner/alias", description: "Unofficial mirror of a real upstream" },
    { full_name: "owner/awesome-tools" },
    { full_name: "owner/list", topics: ["awesome-list"] },
    { full_name: "velella-sh/ours" },
  ].map((fields) => ({ ...template, ...fields, stargazers_count: 100_000_000 }));
  const withExcluded = {
    ...snapshot,
    pages: [{ ...page, repositories: [...excluded, ...page.repositories] }, ...snapshot.pages.slice(1)],
  };
  assert.deepEqual(selectRepositories(withExcluded), selectRepositories(snapshot));
});

type Snapshot = SelectionSnapshot;
type Listing = Snapshot["pages"][number]["repositories"][number];

const qualifiers: Record<string, { qualifiers: string[]; manifest: string }> = {
  npm: { qualifiers: ["language:JavaScript", "language:TypeScript"], manifest: "package.json" },
  pypi: { qualifiers: ["language:Python"], manifest: "pyproject.toml" },
  go: { qualifiers: ["language:Go"], manifest: "go.mod" },
  jvm: { qualifiers: ["language:Java", "language:Kotlin", "language:Groovy"], manifest: "pom.xml" },
  docker: { qualifiers: ["language:Dockerfile", "topic:docker"], manifest: "Dockerfile" },
};

const listing = (name: string, stars: number, extra: Partial<Listing> = {}): Listing => ({
  full_name: name,
  node_id: name,
  description: null,
  private: false,
  fork: false,
  archived: false,
  mirror_url: null,
  stargazers_count: stars,
  topics: [],
  ...extra,
});

const sha = (index: number) => index.toString(16).padStart(40, "0");

/** Twelve repositories per qualifier, descending stars, each with the group's manifest. */
function synthetic(): Snapshot {
  const pages: Snapshot["pages"] = [];
  const commits: Snapshot["commits"] = {};
  let counter = 1;
  for (const [group, { qualifiers: list, manifest }] of Object.entries(qualifiers)) {
    for (const qualifier of list) {
      const repositories = Array.from({ length: 12 }, (_, index) => {
        const name = `${group}-${qualifier.replace(/\W/gu, "")}/repo${index}`;
        commits[name] = { sha: sha(counter++), files: ["README.md", manifest] };
        return listing(name, 5_000 - index);
      });
      pages.push({ qualifier, total: repositories.length, repositories });
    }
  }
  return { selectedOn: "2026-12-07", pages, commits };
}

const clone = (value: Snapshot): Snapshot => JSON.parse(JSON.stringify(value)) as Snapshot;

test("a synthetic snapshot yields ten pins per group with the matching manifest", () => {
  const pins = selectRepositories(synthetic());
  assert.equal(pins.length, 50);
  for (const [group, { manifest }] of Object.entries(qualifiers)) {
    const inGroup = pins.filter((pin) => pin.manifestType === group);
    assert.equal(inGroup.length, 10, group);
    assert.ok(inGroup.every((pin) => pin.manifest === manifest));
    assert.ok(inGroup.every((pin) => pin.selectedOn === "2026-12-07"));
  }
  assert.equal(selectRepositories(synthetic(), 3).length, 15);
});

test("a repository seen in an earlier group is not selected again and duplicates collapse", () => {
  const snapshot = synthetic();
  const shared = listing("shared/everywhere", 9_999);
  snapshot.commits["shared/everywhere"] = { sha: sha(900), files: ["package.json", "go.mod"] };
  for (const page of snapshot.pages.filter((entry) =>
    ["language:JavaScript", "language:Go"].includes(entry.qualifier),
  )) {
    page.repositories.unshift({
      ...shared,
      full_name: page.qualifier === "language:Go" ? "Shared/Everywhere" : shared.full_name,
    });
  }
  const pins = selectRepositories(snapshot);
  assert.equal(pins.filter((pin) => pin.repository.toLowerCase() === "shared/everywhere").length, 1);
  assert.equal(pins[0]?.repository, "shared/everywhere");
  assert.equal(pins[0]?.manifestType, "npm");
});

test("missing or unusable commit observations stop or skip the selection", () => {
  const missing = synthetic();
  delete missing.commits["npm-languageJavaScript/repo0"];
  assert.throws(
    () => selectRepositories(missing),
    /Missing default-branch observation for npm-languageJavaScript\/repo0/u,
  );

  const badSha = synthetic();
  badSha.commits["npm-languageJavaScript/repo0"] = { sha: "XYZ", files: ["package.json"] };
  assert.throws(() => selectRepositories(badSha), /Invalid commit for npm-languageJavaScript\/repo0/u);

  const skipped = synthetic();
  skipped.commits["npm-languageJavaScript/repo0"] = null;
  skipped.commits["npm-languageJavaScript/repo1"] = { sha: sha(901), files: ["README.md"] };
  const pins = selectRepositories(skipped);
  assert.equal(
    pins.some((pin) => pin.repository === "npm-languageJavaScript/repo0" && pin.manifestType === "npm"),
    false,
  );
  assert.equal(pins.filter((pin) => pin.manifestType === "npm").length, 10);

  const tooFew = synthetic();
  for (const name of Object.keys(tooFew.commits).filter((key) => key.startsWith("go-"))) tooFew.commits[name] = null;
  assert.throws(() => selectRepositories(tooFew), /Only 0 eligible go repositories/u);
});

test("a truncated search page that still reaches the selection threshold is rejected", () => {
  const snapshot = synthetic();
  const page = snapshot.pages.find((entry) => entry.qualifier === "language:Python")!;
  page.total = 1_000;
  page.repositories = page.repositories.slice(0, 10);
  assert.throws(
    () => selectRepositories(snapshot),
    /Search page language:Python ends at or above the selection threshold/u,
  );
  page.repositories = [...synthetic().pages.find((entry) => entry.qualifier === "language:Python")!.repositories];
  assert.equal(selectRepositories(clone({ ...snapshot })).length, 50);
});

const script = resolve("dist/tools/repo-scan/select.js");
const realSearch = resolve("tools/repo-scan/search.json");

test("the CLI replays a recorded snapshot to the repository pins and validates its usage", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-select-replay-"));
  try {
    const out = join(dir, "repos.json");
    const ok = spawnSync(process.execPath, [script, "replay", realSearch, out], { encoding: "utf8" });
    assert.equal(ok.status, 0, ok.stderr);
    assert.equal(await readFile(out, "utf8"), await readFile(resolve("tools/repo-scan/repos.json"), "utf8"));
    for (const args of [[], ["replay"], ["replay", realSearch], ["wander", realSearch, out]]) {
      const bad = spawnSync(process.execPath, [script, ...args], { encoding: "utf8" });
      assert.notEqual(bad.status, 0, args.join(" "));
      assert.match(bad.stderr, /Usage: select\.js record\|replay <search\.json> <repos\.json>/u);
    }
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

const fakeGh = `#!/usr/bin/env node
const args = process.argv.slice(2);
const manifests = { javascript: "package.json", typescript: "package.json", python: "pyproject.toml", go: "go.mod",
  java: "pom.xml", kotlin: "pom.xml", groovy: "pom.xml", dockerfile: "Dockerfile", dockertopic: "Dockerfile" };
if (args[0] !== "api") process.exit(2);
if (args[1].startsWith("search/repositories")) {
  const query = decodeURIComponent(/q=([^&]+)/.exec(args[1])[1]);
  const qualifier = query.split(" ")[0];
  const slug = qualifier.replace("language:", "").replace("topic:", "").replace(/\\W/g, "").toLowerCase() + (qualifier.startsWith("topic:") ? "topic" : "");
  if (!query.includes("-org:velella-sh")) process.exit(3);
  const items = [{ n: "nobranch", s: 9000 }, { n: "nonode", s: 8999 }, ...Array.from({ length: 12 }, (_, i) => ({ n: "repo" + i, s: 5000 - i }))].map(({ n, s }) => ({
    full_name: slug + "/" + n, node_id: slug + ":" + n, description: null, private: false, fork: false, archived: false,
    mirror_url: null, stargazers_count: s, topics: [] }));
  process.stdout.write(JSON.stringify({ incomplete_results: process.env.FAKE_INCOMPLETE === "1", total_count: items.length, items }));
} else if (args[1] === "graphql") {
  const id = args.find((arg) => arg.startsWith("id=")).slice(3);
  const [slug, name] = id.split(":");
  if (name === "nonode") process.stdout.write(JSON.stringify({ data: { node: null } }));
  else if (name === "nobranch") process.stdout.write(JSON.stringify({ data: { node: { defaultBranchRef: null } } }));
  else process.stdout.write(JSON.stringify({ data: { node: { defaultBranchRef: { target: { oid: "c".repeat(39) + (name.length % 10),
    tree: { entries: [{ name: "README.md", type: "blob" }, { name: "src", type: "tree" }, { name: manifests[slug], type: "blob" }, { name: "package.json", type: "tree" }] } } } } } }));
} else process.exit(4);
`;

test("the CLI records a selection through the gh CLI, trims the response and can replay it", {
  timeout: 60_000,
}, async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-select-record-"));
  try {
    const bin = join(dir, "bin");
    await import("node:fs/promises").then(({ mkdir }) => mkdir(bin));
    await writeFile(join(bin, "gh"), fakeGh);
    await chmod(join(bin, "gh"), 0o755);
    const env = { ...process.env, PATH: `${bin}:${process.env.PATH ?? ""}` };
    const search = join(dir, "search.json");
    const repos = join(dir, "repos.json");

    const recorded = spawnSync(process.execPath, [script, "record", search, repos], { encoding: "utf8", env });
    assert.equal(recorded.status, 0, recorded.stderr);
    const snapshot = JSON.parse(await readFile(search, "utf8")) as Snapshot;
    assert.equal(snapshot.selectedOn, new Date().toISOString().slice(0, 10));
    assert.equal(snapshot.pages.length, 9);
    for (const page of snapshot.pages) {
      // Trimmed to the first repository below the selection boundary.
      assert.ok(page.repositories.length > 0 && page.repositories.length < 14);
    }
    assert.equal(snapshot.commits["javascript/nobranch"], null);
    assert.equal(snapshot.commits["javascript/nonode"], null);
    const pins = JSON.parse(await readFile(repos, "utf8")) as Array<{ manifestType: string; manifest: string }>;
    assert.equal(pins.length, 50);
    assert.ok(pins.every((pin) => pin.manifest === qualifiers[pin.manifestType]!.manifest));

    const replayed = join(dir, "replayed.json");
    const again = spawnSync(process.execPath, [script, "replay", search, replayed], { encoding: "utf8" });
    assert.equal(again.status, 0, again.stderr);
    assert.equal(await readFile(replayed, "utf8"), await readFile(repos, "utf8"));

    const incomplete = spawnSync(process.execPath, [script, "record", search, repos], {
      encoding: "utf8",
      env: { ...env, FAKE_INCOMPLETE: "1" },
    });
    assert.notEqual(incomplete.status, 0);
    assert.match(incomplete.stderr, /GitHub returned an incomplete search for language:JavaScript/u);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});
