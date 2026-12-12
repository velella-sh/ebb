import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { parseCheckAllInput, runCli } from "../src/cli.js";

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

describe("cli coverage 2", () => {
  it("parseCheckAllInput falls back to newline parsing when JSON-looking input is malformed", () => {
    assert.deepEqual(parseCheckAllInput("{not json\npkg:npm/request@2.88.2"), [
      { purl: "{not json", version: "" },
      { purl: "pkg:npm/request", version: "2.88.2" },
    ]);
    assert.deepEqual(parseCheckAllInput("[1, 2"), [{ purl: "[1, 2", version: "" }]);
  });

  it("check-all recounts statuses and events when --min-confidence keeps a finding", async () => {
    const t = mockIo("pkg:npm/request@2.88.2\npkg:npm/lodash@4.17.21\n");
    const code = await runCli(
      ["check-all", "-", "--format", "json", "--min-confidence", "tentative", "--as-of", "2026-06-01"],
      t.io,
    );
    assert.equal(code, 1);
    const parsed = JSON.parse(t.stdout()) as {
      summary: { total: number; byStatus: Record<string, number>; byEvent: Record<string, number> };
    };
    assert.equal(parsed.summary.total, 2);
    assert.equal(parsed.summary.byStatus.deprecated, 1);
    assert.equal(parsed.summary.byStatus.ok, 1);
    assert.ok((parsed.summary.byEvent.deprecated ?? 0) >= 1);
  });

  it("check-all with --min-confidence keeps error entries and counts them", async () => {
    const t = mockIo("not-a-purl\npkg:npm/lodash@4.17.21\n");
    await runCli(["check-all", "-", "--format", "json", "--min-confidence", "likely"], t.io);
    const parsed = JSON.parse(t.stdout()) as { summary: { errors: number; total: number } };
    assert.equal(parsed.summary.total, 2);
    assert.equal(parsed.summary.errors, 1);
  });

  it("sbom --help prints usage and exits 0", async () => {
    const t = mockIo();
    assert.equal(await runCli(["sbom", "--help"], t.io), 0);
    assert.match(t.stdout(), /Usage: ebb sbom enrich/u);
  });

  it("bridge reads an empty stdin report when given '-' and reports a malformed report", async () => {
    const ok = mockIo("{}");
    assert.equal(await runCli(["bridge", "trivy", "-"], ok.io), 0);
    assert.match(ok.stdout(), /Ebb Lifecycle Bridge Summary \(trivy\)/u);
    const noStdin = mockIo();
    assert.equal(await runCli(["bridge", "grype", "-"], noStdin.io), 2);
    assert.match(noStdin.stderr(), /No stdin stream available/u);
    const bad = mockIo("not json");
    assert.equal(await runCli(["bridge", "grype", "-"], bad.io), 2);
    assert.notEqual(bad.stderr(), "");
    const badScanner = mockIo();
    assert.equal(await runCli(["bridge", "nessus", "-"], badScanner.io), 2);
    assert.match(badScanner.stderr(), /trivy or grype/u);
  });

  it("bridge reports an unreadable report path", async () => {
    const t = mockIo();
    assert.equal(await runCli(["bridge", "trivy", join(tmpdir(), "ebb-missing-report.json")], t.io), 2);
    assert.match(t.stderr(), /Reading file/u);
  });

  it("update --rollback and --from report failures as text and JSON without touching the network", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ebb-cli-update-"));
    const previous = process.env.EBB_DATA_DIR;
    process.env.EBB_DATA_DIR = dir;
    try {
      const text = mockIo();
      assert.equal(await runCli(["update", "--rollback"], text.io), 1);
      assert.match(text.stderr(), /Cannot roll back/u);
      const json = mockIo();
      assert.equal(await runCli(["update", "--rollback", "--json"], json.io), 1);
      assert.equal((JSON.parse(json.stdout()) as { ok: boolean }).ok, false);
      const missing = mockIo();
      assert.equal(await runCli(["update", "--from", join(dir, "none.json"), "--format", "json"], missing.io), 1);
      assert.match((JSON.parse(missing.stdout()) as { message: string }).message, /Could not read bundle file/u);
      const bundle = join(dir, "bundle.json");
      writeFileSync(bundle, "{}");
      const noSignature = mockIo();
      assert.equal(await runCli(["update", "--from", bundle], noSignature.io), 1);
      assert.match(noSignature.stderr(), /Could not read signature file/u);
      const offline = mockIo();
      assert.equal(await runCli(["update", "--offline"], offline.io), 1);
      assert.match(offline.stderr(), /offline mode/u);
    } finally {
      if (previous === undefined) delete process.env.EBB_DATA_DIR;
      else process.env.EBB_DATA_DIR = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("verify reports a missing bundle or signature file and a rejected signature", async () => {
    const dir = mkdtempSync(join(tmpdir(), "ebb-cli-verify-"));
    const previous = process.env.EBB_DATA_DIR;
    process.env.EBB_DATA_DIR = dir;
    try {
      const none = mockIo();
      assert.equal(await runCli(["verify"], none.io), 2);
      assert.match(none.stderr(), /Missing file argument/u);
      const file = join(dir, "artifact.txt");
      const absent = mockIo();
      assert.equal(await runCli(["verify", file], absent.io), 2);
      assert.match(absent.stderr(), /Bundle file not found/u);
      writeFileSync(file, "payload");
      const noSig = mockIo();
      assert.equal(await runCli(["verify", file], noSig.io), 2);
      assert.match(noSig.stderr(), /Signature file not found/u);
      writeFileSync(`${file}.sigstore.json`, "{}");
      const rejected = mockIo();
      assert.equal(await runCli(["verify", file], rejected.io), 2);
      assert.match(rejected.stderr(), /Verification failed/u);
      const rejectedJson = mockIo();
      assert.equal(await runCli(["verify", file, "--format", "json"], rejectedJson.io), 2);
      assert.equal((JSON.parse(rejectedJson.stdout()) as { ok: boolean }).ok, false);
    } finally {
      if (previous === undefined) delete process.env.EBB_DATA_DIR;
      else process.env.EBB_DATA_DIR = previous;
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
