import assert from "node:assert/strict";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, test } from "node:test";

import { refreshActionsInventory } from "../../tools/coverage/refresh-actions-inventory.js";

type Handler = (url: string, init?: RequestInit) => Response | Promise<Response>;

const realFetch = globalThis.fetch;
const realWrite = process.stdout.write;
const savedToken = { GITHUB_TOKEN: process.env.GITHUB_TOKEN, GH_TOKEN: process.env.GH_TOKEN };
let roots: string[] = [];
let output = "";
let requests: Array<{ url: string; init?: RequestInit | undefined }> = [];

const text = (body: string, status = 200) => new Response(body, { status });
const json = (value: unknown) => new Response(JSON.stringify(value));

function stubFetch(handler: Handler): void {
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    requests.push({ url, init });
    return handler(url, init);
  }) as typeof fetch;
}

async function makeRoot(options: {
  actions: Array<{ action: string; coverageLimit?: string }>;
  inventory?: Record<string, unknown>;
  templates?: string[];
}): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "ebb-refresh-inventory-"));
  roots.push(root);
  const expected = join(root, "tools/coverage/expected");
  await mkdir(expected, { recursive: true });
  await writeFile(
    join(expected, "github-actions.json"),
    JSON.stringify({
      schemaVersion: "ebb.actions-scope.v1",
      reviewedAt: "2026-01-01",
      sources: [{ title: "Source", url: "https://example.test/source", accessedAt: "2026-01-01" }],
      actions: options.actions.map((entry) => ({
        ...entry,
        repoUrl: `https://github.com/${entry.action.split("/").slice(0, 2).join("/")}`,
      })),
    }),
  );
  await writeFile(
    join(expected, "github-actions-inventory.json"),
    JSON.stringify({
      schemaVersion: "ebb.actions-inventory.v1",
      reviewedAt: "2026-01-01",
      retiredRuntimes: ["node12", "node16", "node20"],
      actions: options.inventory ?? {},
      ...(options.templates ? { templates: options.templates } : {}),
    }),
  );
  return root;
}

const readInventory = async (root: string) =>
  JSON.parse(await readFile(join(root, "tools/coverage/expected/github-actions-inventory.json"), "utf8")) as {
    reviewedAt: string;
    actions: Record<string, Record<string, unknown>>;
    templates?: string[];
  };

beforeEach(() => {
  output = "";
  requests = [];
  delete process.env.GITHUB_TOKEN;
  delete process.env.GH_TOKEN;
  process.stdout.write = ((chunk: string | Uint8Array) => {
    output += String(chunk);
    return true;
  }) as typeof process.stdout.write;
});

afterEach(async () => {
  globalThis.fetch = realFetch;
  process.stdout.write = realWrite;
  for (const [key, value] of Object.entries(savedToken)) {
    if (value === undefined) delete process.env[key];
    else process.env[key] = value;
  }
  await Promise.all(roots.map((root) => rm(root, { recursive: true, force: true })));
  roots = [];
});

const action = (using: string | null) =>
  using === null ? "name: x\nruns:\n  steps: []\n" : `runs:\n  using: ${using}\n`;

test("refresh records majors, release boundaries and aliases from tags and manifests", async () => {
  process.env.GITHUB_TOKEN = "token-123";
  const root = await makeRoot({
    actions: [{ action: "acme/widget", coverageLimit: "limit note" }, { action: "acme/mono/sub" }],
    templates: ["tpl"],
  });
  const filler = Array.from({ length: 96 }, (_, index) => ({
    name: `nightly-${index}`,
    commit: { sha: "f".repeat(40) },
  }));
  const manifests: Record<string, string> = {
    "acme/widget/v1/action.yml": action("node16"),
    "acme/widget/v1.0.0/action.yml": action("node16"),
    "acme/widget/v1.1.0/action.yml": action("node20"),
    "acme/widget/v2/action.yml": action("node24"),
    "acme/widget/v2.0.0/action.yml": action("node24"),
    "acme/widget/v3/action.yml": ": : not yaml [",
    "acme/widget/v4/action.yaml": action(null),
    "acme/mono/v1/sub/action.yml": action("node20"),
    "acme/mono/v1.0.0/sub/action.yaml": action("node20"),
  };
  stubFetch((url, init) => {
    const tagUrl = /api\.github\.com\/repos\/(.+)\/tags\?per_page=100&page=(\d+)$/.exec(url);
    if (tagUrl) {
      const repo = tagUrl[1];
      assert.equal(new Headers(init?.headers).get("authorization"), "Bearer token-123");
      if (repo === "acme/widget" && tagUrl[2] === "1") {
        return json([
          { name: "v1", commit: { sha: "AAA1" } },
          { name: "v1.0.0", commit: { sha: "aaa1" } },
          { name: "v1.1.0", commit: { sha: "bbb2" } },
          { name: "v2", commit: { sha: "ccc3" } },
          { name: "v2.0.0", commit: { sha: "ccc3" } },
          { name: "v3", commit: { sha: "ddd4" } },
          { name: "v4", commit: { sha: "eee5" } },
          { name: "v5", commit: { sha: "fff6" } },
          { name: "no-sha" },
          ...filler,
        ]);
      }
      if (repo === "acme/widget") return json([{ name: "v0.9.0", commit: { sha: "0009" } }]);
      return json([
        { name: "v1", commit: { sha: "1111" } },
        { name: "v1.0.0", commit: { sha: "1111" } },
      ]);
    }
    const raw = /raw\.githubusercontent\.com\/(.+)$/.exec(url);
    assert.ok(raw, url);
    const body = manifests[raw[1]!];
    return body === undefined ? text("missing", 404) : text(body);
  });

  assert.equal(await refreshActionsInventory(root), true);
  assert.match(output, /refreshed acme\/widget\n.*refreshed acme\/mono\/sub\n/su);

  const inventory = await readInventory(root);
  assert.match(inventory.reviewedAt, /^\d{4}-\d{2}-\d{2}$/u);
  assert.deepEqual(inventory.templates, ["tpl"]);
  const widget = inventory.actions["acme/widget"]!;
  assert.deepEqual(widget.majors, [
    { major: 1, using: "node16", file: "action.yml" },
    { major: 2, using: "node24", file: "action.yml" },
    { major: 3, using: null, file: "action.yml" },
    { major: 4, using: null, file: "action.yaml" },
  ]);
  assert.deepEqual(widget.retiredMajors, [{ major: 1, using: "node16", file: "action.yml" }]);
  assert.deepEqual(widget.aliases, [
    { major: 1, version: "1.0.0" },
    { major: 2, version: "2.0.0" },
  ]);
  assert.equal(widget.notes, "limit note");
  assert.deepEqual(
    (widget.releases as Array<{ version: string }>).map((release) => release.version),
    ["1.0.0", "1.1.0"],
  );
  const mono = inventory.actions["acme/mono/sub"]!;
  assert.deepEqual(mono.majors, [{ major: 1, using: "node20", file: "sub/action.yml" }]);
  assert.equal("releases" in mono, false);
  assert.equal("notes" in mono, false);
  assert.ok(requests.some(({ url }) => url.includes("page=2")));
  const rawHeaders = requests.find(({ url }) => url.includes("raw.githubusercontent"))?.init?.headers as Record<
    string,
    string
  >;
  assert.equal(rawHeaders["User-Agent"], "ebb-actions-inventory");

  // A second run against identical remote state leaves the file alone and keeps the notes.
  const before = await readFile(join(root, "tools/coverage/expected/github-actions-inventory.json"), "utf8");
  assert.equal(await refreshActionsInventory(root), false);
  assert.match(output, /inventory unchanged/u);
  assert.equal(await readFile(join(root, "tools/coverage/expected/github-actions-inventory.json"), "utf8"), before);
});

function isGithubApi(url: string): boolean {
  return new URL(url).hostname === "api.github.com";
}

test("refresh without a token sends no Authorization header and falls back to GH_TOKEN", async () => {
  const root = await makeRoot({ actions: [{ action: "acme/plain" }] });
  const seen: Array<string | null> = [];
  stubFetch((url, init) => {
    if (isGithubApi(url)) seen.push(new Headers(init?.headers).get("authorization"));
    return isGithubApi(url) ? json([]) : text("", 404);
  });
  await refreshActionsInventory(root);
  process.env.GH_TOKEN = "gh-456";
  await refreshActionsInventory(root);
  assert.deepEqual(seen, [null, "Bearer gh-456"]);
  const inventory = await readInventory(root);
  assert.deepEqual(inventory.actions["acme/plain"], { majors: [], retiredMajors: [] });
});

test("refresh surfaces HTTP failures from the tag listing and the manifest probe", async () => {
  const root = await makeRoot({ actions: [{ action: "acme/broken" }] });
  stubFetch(() => text("nope", 500));
  await assert.rejects(refreshActionsInventory(root), /tags\?per_page=100&page=1 failed: HTTP 500/u);

  stubFetch((url) => (isGithubApi(url) ? json([{ name: "v1", commit: { sha: "abc" } }]) : text("denied", 403)));
  await assert.rejects(
    refreshActionsInventory(root),
    /raw\.githubusercontent\.com\/acme\/broken\/v1\/action\.yml failed: HTTP 403/u,
  );
});
