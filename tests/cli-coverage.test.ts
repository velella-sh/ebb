import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { extractPurlAndVersion, parseCheckAllInput, runCli } from "../src/cli.js";
import { VERSION } from "../src/version.js";

function mockIo(stdin?: string) {
  const out: string[] = [];
  const err: string[] = [];
  async function* gen() {
    if (stdin !== undefined) yield Buffer.from(stdin, "utf8");
  }
  return {
    io: {
      stdout: { write: (s: string) => out.push(s) },
      stderr: { write: (s: string) => err.push(s) },
      ...(stdin === undefined ? {} : { stdin: gen() }),
    },
    stdout: () => out.join(""),
    stderr: () => err.join(""),
  };
}

describe("cli coverage", () => {
  it("extractPurlAndVersion handles malformed purls", () => {
    assert.deepEqual(extractPurlAndVersion("pkg:bad@1.0", "2.0"), { purl: "pkg:bad", version: "2.0" });
    assert.deepEqual(extractPurlAndVersion("pkg:bad", "2.0"), { purl: "pkg:bad", version: "2.0" });
    assert.deepEqual(extractPurlAndVersion("pkg:bad@1.0"), { purl: "pkg:bad", version: "1.0" });
    assert.deepEqual(extractPurlAndVersion("pkg:bad@"), { purl: "pkg:bad", version: undefined });
    assert.deepEqual(extractPurlAndVersion("pkg:bad"), { purl: "pkg:bad", version: undefined });
    assert.deepEqual(extractPurlAndVersion("plain", "3"), { purl: "plain", version: "3" });
  });

  it("parseCheckAllInput accepts arrays of strings, objects and other values", () => {
    const items = parseCheckAllInput(
      JSON.stringify(["pkg:npm/a@1.0.0", { purl: "pkg:npm/b", version: "2.0.0" }, { version: 5 }, 42]),
    );
    assert.deepEqual(items, [
      { purl: "pkg:npm/a", version: "1.0.0" },
      { purl: "pkg:npm/b", version: "2.0.0" },
      { purl: "", version: "" },
      { purl: "42", version: "" },
    ]);
    assert.deepEqual(parseCheckAllInput("  "), []);
  });

  it("prints help and version subcommands", async () => {
    const help = mockIo();
    assert.equal(await runCli(["help"], help.io), 0);
    assert.match(help.stdout(), /ebb/i);
    const version = mockIo();
    assert.equal(await runCli(["version"], version.io), 0);
    assert.equal(version.stdout(), `ebb ${VERSION}\n`);
  });

  it("rejects unknown arguments", async () => {
    const t = mockIo();
    assert.equal(await runCli(["--definitely-not-an-option"], t.io), 2);
    assert.match(t.stderr(), /--help/);
  });

  it("rejects an invalid min-confidence", async () => {
    const t = mockIo();
    assert.notEqual(await runCli(["check", "pkg:npm/request@2.88.2", "--min-confidence", "bogus"], t.io), 0);
    assert.match(t.stderr(), /min-confidence/);
  });

  it("check-all filters by minimum confidence and keeps error entries", async () => {
    const input = JSON.stringify(["pkg:npm/request@2.88.2", "pkg:npm/lodash@4.17.21", "pkg:npm/request"]);
    const t = mockIo(input);
    const code = await runCli(["check-all", "-", "--format", "json", "--min-confidence", "confirmed"], t.io);
    assert.ok(code === 0 || code === 1);
    const parsed = JSON.parse(t.stdout()) as { summary: { total: number; errors: number } };
    assert.equal(parsed.summary.total, 3);
    assert.ok(parsed.summary.errors >= 1);
  });

  it("check-all without a stdin stream fails cleanly", async () => {
    const t = mockIo();
    assert.notEqual(await runCli(["check-all", "-"], t.io), 0);
    assert.match(t.stderr(), /No stdin stream available/);
  });

  it("recent renders markdown", async () => {
    const t = mockIo();
    const code = await runCli(
      ["recent", "--within", "20y", "--as-of", "2026-06-01", "--ecosystem", "npm", "--format", "markdown"],
      t.io,
    );
    assert.equal(code, 0);
    assert.match(t.stdout(), /### Recent Lifecycle Deadlines/);
  });
});
