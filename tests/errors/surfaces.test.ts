import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import fs from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import { pathToFileURL } from "node:url";
import { runCli } from "../../src/cli.js";
import { getDataLoader, setDataLoader } from "../../src/data/load.js";
import { resolveActiveDataSync } from "../../src/data-source.js";
import { rollback, update } from "../../src/data-update.js";
import { EBB_ERROR_CODES, EbbError, type EbbErrorCode, errorDetails } from "../../src/errors.js";
import { McpServer } from "../../src/mcp/server.js";
import { findPackageFileSync } from "../../src/package-files.js";
import { parsePurl } from "../../src/purl.js";
import { required } from "../../src/required.js";
import { daysLeft } from "../../src/result.js";
import { sourcesOf } from "../../src/sources-of.js";
import { versContains } from "../../src/vers.js";

type Details = ReturnType<typeof errorDetails>;
const npmPurl = "pkg:npm/request";
const invalidPurl = "pkg:1npm/request";
const invalidDate = "2026-02-29";

function checkParts(code: EbbErrorCode, text: string, details?: Details) {
  const match = /^Error: (.+)\nFix: (.+)\nDocs: (https:\/\/velella\.sh\/ebb\/errors\/#.+)$/.exec(text.trim());
  assert.ok(match, `missing a diagnostic part: ${text}`);
  const actual = { code, message: match[1], fix: match[2], docs: match[3] };
  assert.equal(actual.docs, `https://velella.sh/ebb/errors/#${code}`);
  if (details) {
    for (const [field, value] of Object.entries(actual)) {
      assert.equal(details[field as keyof Details], value, `diagnostic field ${field}`);
    }
  }
}

it("snapshots real library, CLI text, CLI JSON, and MCP failures", async (t) => {
  const cache = mkdtempSync(join(tmpdir(), "ebb-error-snapshot-"));
  const oldCache = process.env.EBB_DATA_DIR;
  const oldOffline = process.env.EBB_OFFLINE;
  process.env.EBB_DATA_DIR = cache;
  delete process.env.EBB_OFFLINE;
  t.after(() => {
    if (oldCache === undefined) delete process.env.EBB_DATA_DIR;
    else process.env.EBB_DATA_DIR = oldCache;
    if (oldOffline === undefined) delete process.env.EBB_OFFLINE;
    else process.env.EBB_OFFLINE = oldOffline;
    rmSync(cache, { force: true, recursive: true });
  });

  // Only external I/O is replaced. Both the library and the CLI call the real updater.
  let fetchFailure = "ECONNREFUSED";
  const fetchMock = t.mock.method(globalThis, "fetch", async () => {
    if (fetchFailure === "HTTP429") return new Response(null, { status: 429 });
    if (fetchFailure === "HTTP407") return new Response(null, { status: 407 });
    if (fetchFailure === "HTTP404") return new Response(null, { status: 404 });
    throw Object.assign(new Error(fetchFailure), { code: fetchFailure });
  });

  let readOnlyCache = false;
  const realAccess = fs.access;
  const accessMock = t.mock.method(fs, "access", async (...args: Parameters<typeof fs.access>) => {
    if (readOnlyCache && args[0] === join(cache, "data")) {
      throw Object.assign(new Error("EACCES"), { code: "EACCES" });
    }
    await realAccess(...args);
  });
  syncBuiltinESMExports();
  t.after(() => {
    fetchMock.mock.restore();
    accessMock.mock.restore();
    syncBuiltinESMExports();
  });

  const library: Partial<Record<EbbErrorCode, Details>> = {};
  async function snapshotLibrary(code: EbbErrorCode, action: () => unknown) {
    await assert.rejects(
      async () => action(),
      (error) => {
        assert.ok(error instanceof EbbError, String(error));
        assert.equal(error.code, code);
        library[code] = errorDetails(error);
        return true;
      },
    );
  }

  await snapshotLibrary("invalid-purl", () => parsePurl(invalidPurl));
  await snapshotLibrary("invalid-version", () => versContains("vers:npm/2.0.0", "bad-version"));
  await snapshotLibrary("invalid-data-version", () => resolveActiveDataSync({ pinnedVersion: "January" }));
  await snapshotLibrary("data-unavailable", () => resolveActiveDataSync({ pinnedVersion: "9999.99.99" }));
  await snapshotLibrary("invalid-date", () => daysLeft(null, invalidDate));
  await snapshotLibrary("package-file-not-found", () => findPackageFileSync("missing.json", pathToFileURL("/").href));
  await snapshotLibrary("rule-not-found", () => sourcesOf("missing.test.rule"));
  await snapshotLibrary("internal", () => required(undefined, "test-fixture"));
  await snapshotLibrary("offline", () => update({ offline: true }));
  await snapshotLibrary("data-update-failed", () => rollback());
  for (const [code, failure] of [
    ["no-network", "ECONNREFUSED"],
    ["dns-failure", "ENOTFOUND"],
    ["proxy-error", "HTTP407"],
    ["rate-limited", "HTTP429"],
  ] as const) {
    fetchFailure = failure;
    await snapshotLibrary(code, () => update());
  }
  readOnlyCache = true;
  await snapshotLibrary("cache-read-only", () => rollback());
  readOnlyCache = false;
  assert.deepEqual(Object.keys(library).sort(), [...EBB_ERROR_CODES].sort());

  const cli: Partial<Record<EbbErrorCode, { exit: number; text: string; json: Details }>> = {};
  async function captureCli(args: string[]) {
    let stdout = "";
    let stderr = "";
    const exit = await runCli(["--quiet", ...args], {
      stdout: { write: (chunk) => (stdout += chunk) },
      stderr: { write: (chunk) => (stderr += chunk) },
    });
    return { exit, stdout, stderr };
  }
  async function snapshotCli(code: EbbErrorCode, exit: number, args: string[]) {
    const text = await captureCli(args);
    const json = await captureCli([...args, "--json"]);
    assert.equal(text.exit, exit, text.stderr);
    assert.equal(json.exit, exit, json.stderr);
    const details = JSON.parse(json.stderr || json.stdout);
    checkParts(code, text.stderr, details);
    cli[code] = { exit, text: text.stderr.trim(), json: details };
  }

  await snapshotCli("invalid-purl", 2, ["check", invalidPurl, "2.88.2"]);
  await snapshotCli("invalid-version", 2, ["check", "pkg:pypi/django", "bad-version"]);
  await snapshotCli("invalid-data-version", 1, ["update", "January"]);
  await snapshotCli("data-unavailable", 2, ["diff", "9999.99.99", "active"]);
  await snapshotCli("invalid-date", 2, ["as-of", invalidDate, npmPurl, "2.88.2"]);
  await snapshotCli("package-file-not-found", 2, ["check-all", join(cache, "missing-input.json")]);
  await snapshotCli("rule-not-found", 2, ["sources", "missing.test.rule"]);
  await snapshotCli("internal", 2, ["unknown-command"]);
  await snapshotCli("offline", 1, ["update", "--offline"]);
  await snapshotCli("data-update-failed", 1, ["update", "--rollback"]);
  for (const [code, failure] of [
    ["no-network", "ECONNREFUSED"],
    ["dns-failure", "ENOTFOUND"],
    ["proxy-error", "HTTP407"],
    ["rate-limited", "HTTP429"],
  ] as const) {
    fetchFailure = failure;
    await snapshotCli(code, 1, ["update"]);
  }
  readOnlyCache = true;
  await snapshotCli("cache-read-only", 1, ["update", "--rollback"]);
  readOnlyCache = false;
  assert.deepEqual(Object.keys(cli).sort(), [...EBB_ERROR_CODES].sort());

  const server = new McpServer();
  const mcp: Record<string, { text: string; json: Details }> = {};
  async function snapshotMcp(name: string, args: Record<string, unknown>, code: EbbErrorCode, label = code) {
    const response = await server.handleMessage({
      jsonrpc: "2.0",
      id: 1,
      method: "tools/call",
      params: { name, arguments: args },
    });
    const result = (
      response as { result: { isError: boolean; content: Array<{ text: string }>; structuredContent: Details } }
    ).result;
    assert.equal(result.isError, true, JSON.stringify(result));
    const text = result.content[0]!.text;
    checkParts(code, text, result.structuredContent);
    mcp[`${name}/${label}`] = { text, json: result.structuredContent };
  }

  await snapshotMcp("check", { purl: invalidPurl, version: "2.88.2" }, "invalid-purl");
  await snapshotMcp("check", { purl: "pkg:pypi/django", version: "bad-version" }, "invalid-version");
  await snapshotMcp("check", { purl: npmPurl, version: "2.88.2", as_of: invalidDate }, "invalid-date");
  await snapshotMcp("check_all", {}, "invalid-purl");
  await snapshotMcp("check_all", { purls: [npmPurl], as_of: invalidDate }, "invalid-date");
  await snapshotMcp("check_install", {}, "internal");
  await snapshotMcp("check_install", { command: "npm install request", as_of: invalidDate }, "invalid-date");
  await snapshotMcp("diff", { from: "9999.99.99" }, "data-unavailable");
  await snapshotMcp("pick_version", { purl: invalidPurl }, "invalid-purl");
  await snapshotMcp("pick_version", { purl: npmPurl, as_of: invalidDate }, "invalid-date");
  await snapshotMcp("predict_eol", { purl: invalidPurl, version: "1.0" }, "invalid-purl");
  await snapshotMcp("predict_eol", { purl: "pkg:generic/golang", version: "bad-version" }, "invalid-version");
  await snapshotMcp("replacement_for", { purl: invalidPurl, version: "2.88.2" }, "invalid-purl");
  await snapshotMcp("replacement_for", { purl: "pkg:pypi/django", version: "bad-version" }, "invalid-version");
  const runtime = {
    purl: "pkg:pypi/django",
    version: "5.2",
    runtimePurl: "pkg:generic/python",
    runtimeVersion: "3.13",
  };
  await snapshotMcp("runtime_support", { ...runtime, purl: invalidPurl }, "invalid-purl");
  await snapshotMcp("runtime_support", { ...runtime, version: "bad-version" }, "invalid-version");
  await snapshotMcp("sources_of", { ruleId: "missing.test.rule" }, "rule-not-found");
  await snapshotMcp("sources_of", { ruleId: "missing.test.rule", as_of: invalidDate }, "invalid-date");
  await snapshotMcp("upcoming", { purl: invalidPurl }, "invalid-purl");
  await snapshotMcp("upcoming", { as_of: invalidDate }, "invalid-date");
  await snapshotMcp("missing_tool", {}, "internal");

  const loader = getDataLoader();
  setDataLoader({ read: async () => ({}) });
  try {
    await snapshotMcp("check", { purl: npmPurl, version: "2.88.2" }, "data-unavailable");
    await snapshotMcp("pick_version", { purl: npmPurl }, "data-unavailable");
    await snapshotMcp("predict_eol", { purl: "pkg:generic/golang", version: "1.26" }, "data-unavailable");
    await snapshotMcp("replacement_for", { purl: npmPurl, version: "2.88.2" }, "data-unavailable");
    await snapshotMcp("upcoming", { purl: npmPurl }, "data-unavailable");
  } finally {
    setDataLoader(loader);
  }

  const actual = `${JSON.stringify(
    { library, cli, mcp },
    (_key, value: unknown) => (typeof value === "string" ? value.replaceAll(cache, "<cache>") : value),
    2,
  )}\n`;
  const path = "tests/errors/snapshots/diagnostics.json";
  if (process.env.UPDATE_EBB_ERROR_SNAPSHOTS === "1") {
    mkdirSync("tests/errors/snapshots", { recursive: true });
    writeFileSync(path, actual);
  }
  assert.equal(actual, readFileSync(path, "utf8"));
});
