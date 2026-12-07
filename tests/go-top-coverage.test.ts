import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

import { GO_TOP_FILE, readGoSelection, refreshGoSelection } from "../tools/importers/selection/go-top.js";

const script = join(process.cwd(), "dist", "tools", "importers", "selection", "go-top.js");

const page = (start: number, overrides: Record<string, unknown> = {}) => ({
  incomplete_results: false,
  items: Array.from({ length: 100 }, (_, i) => ({
    full_name: `o/r${start + i}`,
    default_branch: i === 0 ? "feat/x y" : "main",
    private: false,
  })),
  ...overrides,
});

function fakeFetch(opts: { pages?: unknown[]; manifest?: (url: string) => Response } = {}): typeof fetch {
  const pages = opts.pages ?? Array.from({ length: 10 }, (_, i) => page(i * 100));
  return (async (input: string | URL) => {
    const url = String(input);
    if (url.startsWith("https://api.github.com/search/repositories")) {
      const n = Number(new URL(url).searchParams.get("page"));
      const body = pages[n - 1];
      if (body === "fail") return new Response("{}", { status: 503 });
      return new Response(JSON.stringify(body), { status: 200 });
    }
    return opts.manifest ? opts.manifest(url) : new Response("module m\n\nrequire example.com/dep v1.0.0\n");
  }) as typeof fetch;
}

test("readGoSelection reads the committed selection and a custom path", async () => {
  const committed = await readGoSelection();
  assert.ok(committed.modules.length > 0);
  assert.equal(GO_TOP_FILE.endsWith("go-top.json"), true);
  const dir = await mkdtemp(join(tmpdir(), "ebb-go-top-"));
  try {
    const file = join(dir, "s.json");
    await writeFile(file, JSON.stringify({ observedAt: "2026-01-01" }));
    assert.equal((await readGoSelection(file)).observedAt, "2026-01-01");
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("refreshGoSelection validates search pages", async () => {
  await assert.rejects(() => refreshGoSelection("t", fakeFetch({ pages: ["fail"] })), /HTTP 503/);
  await assert.rejects(
    () => refreshGoSelection("t", fakeFetch({ pages: [page(0, { incomplete_results: true })] })),
    /Incomplete GitHub search page 1/,
  );
  const short = { incomplete_results: false, items: [] };
  await assert.rejects(() => refreshGoSelection("t", fakeFetch({ pages: [short] })), /Incomplete GitHub search page/);
  const priv = page(0);
  (priv.items[3] as { private: boolean }).private = true;
  await assert.rejects(() => refreshGoSelection("t", fakeFetch({ pages: [priv] })), /non-public/);
  const dup = Array.from({ length: 10 }, () => page(0));
  await assert.rejects(() => refreshGoSelection("t", fakeFetch({ pages: dup })), /only 100 unique/);
});

test("refreshGoSelection tolerates missing root manifests and fails on server errors", async () => {
  const fetcher = fakeFetch({
    manifest: (url) => (url.includes("/r0/") ? new Response("", { status: 404 }) : new Response("", { status: 500 })),
  });
  await assert.rejects(() => refreshGoSelection("t", fetcher), /o\/r1 root manifest failed: HTTP 500/);
});

test("cli requires a token and at most one output argument", () => {
  const env = { ...process.env };
  delete env.GH_TOKEN;
  const many = spawnSync(process.execPath, [script, "a", "b"], { encoding: "utf8", env });
  assert.notEqual(many.status, 0);
  assert.match(many.stderr, /Usage: node dist\/tools\/importers\/selection\/go-top\.js/);
  const noToken = spawnSync(process.execPath, [script], { encoding: "utf8", env });
  assert.notEqual(noToken.status, 0);
  assert.match(noToken.stderr, /GH_TOKEN is required/);
});
