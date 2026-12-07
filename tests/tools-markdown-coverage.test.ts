import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
  buildPermalinkMap,
  categorizeUrl,
  checkExternalLinks,
  checkInternalLinks,
  escapeTableCell,
  extractMarkdownLinks,
  getMarkdownFiles,
  resolveInternalLink,
  runMarkdownCli,
} from "../tools/markdown.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ebb-md-"));
});
afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

function write(rel: string, content: string): string {
  const full = join(root, rel);
  mkdirSync(dirname(full), { recursive: true });
  writeFileSync(full, content);
  return full;
}

describe("tools/markdown coverage", () => {
  it("escapes table cells", () => {
    assert.equal(escapeTableCell("a|b\\c\r\nd\ne"), "a\\|b\\\\c d e");
  });

  it("categorizes urls", () => {
    assert.equal(categorizeUrl(""), "other");
    assert.equal(categorizeUrl("https://x.test"), "http");
    assert.equal(categorizeUrl("mailto:a@b.c"), "other");
    assert.equal(categorizeUrl("./a.md"), "internal");
  });

  it("extracts links with titles, angle brackets and images", () => {
    const md = [
      '[a](foo.md "title")',
      "[b](<bar baz.md> 'x')",
      "[c](mailto:a@b.c)",
      '<img src="img/x.png"> <img src="data:image/png;base64,AAA">',
    ].join("\n");
    const links = extractMarkdownLinks(md, "f.md");
    assert.deepEqual(
      links.map((l) => l.url),
      ["foo.md", "bar baz.md", "img/x.png"],
    );
  });

  it("builds permalink maps and lists markdown files", () => {
    const docs = join(root, "docs");
    write("docs/a.md", "---\npermalink: /alpha/\n---\n# A");
    write("docs/sub/b.md", "---\npermalink: /beta\n---\n# B");
    write("docs/.hidden/c.md", "# hidden");
    write("docs/node_modules/d.md", "# dep");
    write("docs/e.txt", "no");
    const map = buildPermalinkMap(docs);
    assert.ok(map.has("/alpha"));
    assert.ok(map.has("/beta/"));
    assert.ok(map.has("/a"));
    assert.equal(buildPermalinkMap(join(root, "missing")).size, 0);
    const files = getMarkdownFiles(docs).map((f) => f.slice(root.length));
    assert.deepEqual(files.sort(), ["/docs/a.md", "/docs/sub/b.md"]);
    assert.deepEqual(getMarkdownFiles(join(root, "nope")), []);
  });

  it("resolves internal links through every strategy", () => {
    const docs = join(root, "docs");
    const a = write("docs/a.md", "---\npermalink: /alpha/\n---\n# A");
    write("docs/guide/index.md", "# G");
    write("docs/guide2.md", "# G2");
    write("top.md", "# top");
    write("docs/only.md", "# only");
    const map = buildPermalinkMap(docs);
    const mk = (url: string) => ({ file: a, line: 1, text: "", url, isInternal: true });
    assert.deepEqual(resolveInternalLink(mk("#Sec"), root, map), { targetPath: a, anchor: "sec" });
    assert.equal(resolveInternalLink(mk("/alpha/"), root, map).targetPath, a);
    assert.equal(resolveInternalLink(mk("/top.md"), root, map).targetPath, join(root, "top.md"));
    assert.equal(resolveInternalLink(mk("/ebb/only.md"), root, map).targetPath, join(docs, "only.md"));
    assert.equal(resolveInternalLink(mk("/only.md"), root, map).targetPath, join(docs, "only.md"));
    assert.equal(resolveInternalLink(mk("guide2"), root, map).targetPath, join(docs, "guide2.md"));
    assert.equal(resolveInternalLink(mk("guide"), root, map).targetPath, join(docs, "guide"));
    assert.equal(resolveInternalLink(mk("guide/x"), root, map).targetPath, null);
    assert.equal(resolveInternalLink(mk("../top.md"), root, map).targetPath, join(root, "top.md"));
    assert.equal(resolveInternalLink(mk("top.md"), root, map).targetPath, join(root, "top.md"));
    assert.equal(resolveInternalLink(mk("/missing"), root, map).targetPath, null);
  });

  it("resolves directory index candidates", () => {
    const file = write("docs/a.md", "# A");
    write("docs/sec/index.md", "# S");
    const link = { file, line: 1, text: "", url: "sec", isInternal: true };
    // A bare directory exists, so the relative candidate wins.
    assert.equal(resolveInternalLink(link, root, new Map()).targetPath, join(root, "docs", "sec"));
  });

  it("reports broken internal links, anchors and frontmatter", () => {
    write("docs/target.md", "# Real Heading\n<a id='custom'></a>\n");
    write("docs/noheads.md", "plain text\n");
    write("docs/plain.txt", "x");
    const f = write(
      "docs/src.md",
      [
        "---\nkey: [unclosed\n---",
        "[ok](target.md#real-heading)",
        "[custom](target.md#custom)",
        "[bad anchor](target.md#nope)",
        "[none](noheads.md#anything)",
        "[txt](plain.txt#x)",
        "[missing](gone.md)",
        "[ext](https://example.com)",
      ].join("\n"),
    );
    const good = write("docs/good.md", "---\nk: v\n---\n[ok](target.md)");
    const broken = checkInternalLinks([f, good, join(root, "ghost.md")], root);
    const reasons = broken.map((b) => b.reason);
    assert.ok(reasons.some((r) => r.startsWith("Invalid YAML frontmatter")));
    assert.ok(reasons.some((r) => r.includes('Heading anchor "#nope"')));
    assert.ok(reasons.some((r) => r.includes('"gone.md"')));
    assert.equal(broken.length, 3);
  });

  it("checks external links with a stubbed fetch", async () => {
    const f = write(
      "docs/ext.md",
      [
        "[a](https://ok.test/)",
        "[b](https://head-fail.test/)",
        "[c](https://dead.test/)",
        "[d](https://dead.test/)",
        "[e](https://boom.test/)",
        "[f](https://forbidden.test/)",
        "[g](https://ok.test/)",
        "[i](local.md)",
      ].join("\n"),
    );
    const real = globalThis.fetch;
    const calls: string[] = [];
    globalThis.fetch = (async (url: string, init?: RequestInit) => {
      calls.push(`${init?.method} ${url}`);
      if (url.includes("boom")) throw new Error("network down");
      if (url.includes("dead")) return { status: 404 };
      if (url.includes("forbidden")) return { status: 403 };
      if (url.includes("head-fail")) return { status: init?.method === "HEAD" ? 405 : 200 };
      return { status: 200 };
    }) as unknown as typeof fetch;
    try {
      const broken = await checkExternalLinks([f, join(root, "ghost.md")], 1000);
      assert.deepEqual(
        broken.map((b) => b.reason),
        ["HTTP 404", "HTTP 404", "network down"],
      );
      assert.ok(calls.includes("GET https://head-fail.test/"));
    } finally {
      globalThis.fetch = real;
    }
  });

  it("runs the CLI against the working directory", async () => {
    write("README.md", "[ok](docs/a.md)\n");
    write("docs/a.md", "# A\n");
    const cwd = process.cwd();
    const out: string[] = [];
    const err: string[] = [];
    const realOut = process.stdout.write.bind(process.stdout);
    const realErr = process.stderr.write.bind(process.stderr);
    const realFetch = globalThis.fetch;
    process.chdir(root);
    process.stdout.write = ((s: string) => (out.push(String(s)), true)) as typeof process.stdout.write;
    process.stderr.write = ((s: string) => (err.push(String(s)), true)) as typeof process.stderr.write;
    globalThis.fetch = (async () => ({ status: 200 })) as unknown as typeof fetch;
    try {
      assert.equal(await runMarkdownCli([]), 0);
      assert.equal(await runMarkdownCli(["--check-external"]), 0);
      write("docs/ext.md", "[x](https://ok.test/)\n");
      globalThis.fetch = (async () => ({ status: 500 })) as unknown as typeof fetch;
      assert.equal(await runMarkdownCli(["--check-external", "--check-internal"]), 0);
      write("docs/bad.md", "[x](missing.md)\n");
      assert.equal(await runMarkdownCli(["--check-internal"]), 1);
    } finally {
      process.chdir(cwd);
      process.stdout.write = realOut;
      process.stderr.write = realErr;
      globalThis.fetch = realFetch;
    }
    const text = out.join("");
    assert.match(text, /All internal documentation links verified/);
    assert.match(text, /All external documentation links reachable/);
    assert.match(text, /potentially broken external links/);
    assert.match(err.join(""), /docs\/bad.md:1/);
  });
});
