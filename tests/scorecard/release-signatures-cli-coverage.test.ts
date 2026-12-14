import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import { after, before, test } from "node:test";

import { cutoffPlan, verifyCutoffOriginals } from "../../tools/scorecard/release-signatures.js";

const tool = "dist/tools/scorecard/release-signatures.js";
const sha = (text: string) => createHash("sha256").update(text).digest("hex");

// Fake `gh` and `cosign` executables keep the tool offline and let the test see every command it issues.
const fakeGh = `#!/usr/bin/env node
const fs = require("fs");
const a = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_LOG, "gh " + a.join(" ") + "\\n");
if (a[0] === "release" && a[1] === "view") {
  console.log(JSON.stringify({ assets: JSON.parse(process.env.FAKE_ASSETS).map((name) => ({ name })) }));
} else if (a[0] === "release" && a[1] === "download") {
  const files = JSON.parse(process.env.FAKE_FILES || "{}");
  for (let i = 0; i < a.length; i++) if (a[i] === "--pattern") fs.writeFileSync(a[i + 1], files[a[i + 1]] ?? "x");
} else if (a[0] === "attestation" && process.env.FAKE_RECOVERY) {
  if (a.includes("--predicate-type")) console.log(process.env.FAKE_RECOVERY);
  else if (a[2].startsWith("ebb-conformance-")) process.exit(1);
} else if (a[0] === "api" && a[1].includes("/commits/")) {
  console.log(process.env.FAKE_TAG_COMMIT);
} else if (a[0] === "api") {
  console.log(fs.readFileSync(process.env.FAKE_API, "utf8"));
}
`;
const fakeCosign = `#!/usr/bin/env node
require("fs").appendFileSync(process.env.FAKE_LOG, "cosign " + process.argv.slice(2).join(" ") + "\\n");
process.exit(Number(process.env.FAKE_COSIGN_EXIT || 0));
`;

let bin: string;
let work: string;

before(async () => {
  bin = await mkdtemp(join(tmpdir(), "ebb-fake-bin-"));
  work = await mkdtemp(join(tmpdir(), "ebb-fake-work-"));
  for (const [name, body] of [
    ["gh", fakeGh],
    ["cosign", fakeCosign],
  ] as const) {
    await writeFile(join(bin, name), body);
    await chmod(join(bin, name), 0o755);
  }
  await writeFile(
    join(work, "cutoff-api.json"),
    await readFile("tests/scorecard/fixtures/december-2026-cutoff-assets.json"),
  );
});

after(async () => {
  await rm(bin, { recursive: true, force: true });
  await rm(work, { recursive: true, force: true });
});

let counter = 0;
async function run(args: string[], env: Record<string, string> = {}) {
  const log = join(work, `log-${counter++}.txt`);
  await writeFile(log, "");
  const result = spawnSync(process.execPath, [tool, ...args], {
    encoding: "utf8",
    env: {
      ...process.env,
      PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`,
      FAKE_LOG: log,
      FAKE_API: join(work, "cutoff-api.json"),
      ...env,
    },
  });
  return { ...result, commands: (await readFile(log, "utf8")).trim().split("\n").filter(Boolean) };
}

const signed = (names: string[]) => names.flatMap((name) => [name, `${name}.sigstore.json`]);

function reportRelease(payload: string, sums = sha(payload)) {
  const files = { SHA256SUMS: `${sums}  report.json\n`, "report.json": payload };
  return { assets: JSON.stringify(signed(["SHA256SUMS", "report.json"])), files: JSON.stringify(files) };
}

test("usage errors are reported without running anything", async () => {
  for (const args of [
    [],
    ["verify"],
    ["verify", "bad repo", "v1.0.0"],
    ["verify", "a/b", "nope"],
    ["other", "a/b", "v1.0.0"],
  ]) {
    const result = await run(args);
    assert.equal(result.status, 1, args.join(" "));
    assert.match(result.stderr, /Usage: release-signatures/);
    assert.deepEqual(result.commands, []);
  }
});

test("a signed repo-scan release is verified with cosign and its checksum list", async () => {
  const { assets, files } = reportRelease("payload");
  const result = await run(["verify", "owner/repo", "repo-scan-2026-12-06"], {
    FAKE_ASSETS: assets,
    FAKE_FILES: files,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /repo-scan-2026-12-06: verified 2 signed assets/);
  const verifies = result.commands.filter((line) => line.startsWith("cosign verify-blob"));
  assert.equal(verifies.length, 2);
  assert.match(verifies[0] ?? "", /repo-scan\\\.yml@/);
  assert.match(verifies[0] ?? "", /tags\/repo-scan-2026-12-06/);
});

test("the first repo-scan release is pinned to its workflow commit", async () => {
  const { assets, files } = reportRelease("payload");
  const result = await run(["verify", "velella-sh/ebb", "repo-scan-2026-12-05"], {
    FAKE_ASSETS: assets,
    FAKE_FILES: files,
  });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.commands.some((line) => line.includes("--certificate-github-workflow-sha a1b24aeb")));
});

test("a cutoff release uses the cutoff signing workflows", async () => {
  const { assets, files } = reportRelease("payload");
  const result = await run(["verify", "owner/repo", "cutoff-2026-12-06"], { FAKE_ASSETS: assets, FAKE_FILES: files });
  assert.equal(result.status, 0, result.stderr);
  assert.ok(result.commands.some((line) => line.includes("cutoff-record|sign-release-assets")));
});

test("checksum mismatches and incomplete checksum lists are rejected", async () => {
  const wrong = reportRelease("payload", sha("different"));
  const mismatch = await run(["verify", "owner/repo", "repo-scan-2026-12-06"], {
    FAKE_ASSETS: wrong.assets,
    FAKE_FILES: wrong.files,
  });
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stderr, /SHA-256 mismatch for report\.json/);

  const partial = reportRelease("payload");
  const files = JSON.stringify({ SHA256SUMS: `${sha("payload")}  other.json\n`, "report.json": "payload" });
  const incomplete = await run(["verify", "owner/repo", "repo-scan-2026-12-06"], {
    FAKE_ASSETS: partial.assets,
    FAKE_FILES: files,
  });
  assert.equal(incomplete.status, 1);
  assert.match(incomplete.stderr, /does not describe the published report payloads/);
});

test("data releases verify each asset with cosign", async () => {
  const assets = JSON.stringify(signed(["ebb-data-2026.12.04.json", "release-log.jsonl"]));
  const result = await run(["verify", "owner/repo", "data-v2026.12.04"], { FAKE_ASSETS: assets });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /verified 2 signed assets/);
  assert.ok(result.commands.some((line) => line.includes("data-release")));
});

test("the provenance audit verifies data payloads beyond the consumer signatures", async () => {
  const args = ["verify-provenance", "owner/repo", "data-v2026.12.04"];
  const legacy = [...signed(["ebb-data-2026.12.04.json", "release-log.jsonl"]), "SHA256SUMS"];
  const missing = await run(args, { FAKE_ASSETS: JSON.stringify(legacy) });
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /no original build provenance/);

  const source = "a".repeat(40);
  const envelope = { payloadType: "application/vnd.in-toto+json", payload: "signed statement" };
  const assets = JSON.stringify([...legacy, "release-provenance.sigstore.json", "release-provenance.intoto.jsonl"]);
  const audited = await run(args, {
    FAKE_ASSETS: assets,
    FAKE_FILES: JSON.stringify({
      "release-provenance.sigstore.json": JSON.stringify({ dsseEnvelope: envelope }),
      "release-provenance.intoto.jsonl": JSON.stringify(envelope),
    }),
    FAKE_TAG_COMMIT: source,
  });
  assert.equal(audited.status, 0, audited.stderr);
  const verifies = audited.commands.filter((line) => line.startsWith("gh attestation verify"));
  assert.equal(verifies.length, 3);
  assert.ok(verifies.some((line) => line.includes("verify SHA256SUMS --bundle release-provenance.sigstore.json")));
  assert.ok(verifies.every((line) => line.includes(`--source-digest ${source}`)));

  const mismatch = await run(args, {
    FAKE_ASSETS: assets,
    FAKE_FILES: JSON.stringify({
      "release-provenance.sigstore.json": JSON.stringify({ dsseEnvelope: envelope }),
      "release-provenance.intoto.jsonl": JSON.stringify({ ...envelope, payload: "changed" }),
    }),
    FAKE_TAG_COMMIT: source,
  });
  assert.equal(mismatch.status, 1);
  assert.match(mismatch.stderr, /does not match the verified provenance bundle/);
});

test("software releases verify build attestations per asset workflow", async () => {
  const assets = JSON.stringify(signed(["velella-ebb-1.2.3.tgz", "ebb-conformance-1.2.3.tar.gz"]));
  const result = await run(["verify", "owner/repo", "v1.2.3"], { FAKE_ASSETS: assets });
  assert.equal(result.status, 0, result.stderr);
  const attestations = result.commands.filter((line) => line.startsWith("gh attestation verify"));
  assert.equal(attestations.length, 2);
  assert.ok(attestations.some((line) => line.includes("owner/repo/.github/workflows/conformance-asset.yml")));
  assert.ok(attestations.some((line) => line.includes("owner/repo/.github/workflows/release.yml")));
});

test("recovered conformance requires a verified main attestation bound to the exact tag and commit", async () => {
  const commit = "ab".repeat(20);
  const assets = JSON.stringify(signed(["velella-ebb-1.2.3.tgz", "ebb-conformance-1.2.3.tar.gz"]));
  for (const [tag, source, expected] of [
    ["v1.2.3", commit, 0],
    ["v2.0.0", commit, 1],
    ["v1.2.3", "cd".repeat(20), 1],
  ] as const) {
    const result = await run(["verify", "owner/repo", "v1.2.3"], {
      FAKE_ASSETS: assets,
      FAKE_TAG_COMMIT: commit,
      FAKE_RECOVERY: JSON.stringify([{ verificationResult: { statement: { predicate: { tag, commit: source } } } }]),
    });
    assert.equal(result.status, expected, result.stderr);
    assert.ok(
      result.commands.some((line) =>
        line.includes(
          "--source-ref refs/heads/main --predicate-type https://velella.sh/ebb/attestations/conformance-recovery/v1",
        ),
      ),
    );
    assert.ok(result.commands.includes("gh api repos/owner/repo/commits/refs%2Ftags%2Fv1.2.3 --jq .sha"));
    if (expected !== 0) assert.match(result.stderr, /Recovery attestation does not match the release tag/);
  }
});

test("missing signatures stop the run before any download", async () => {
  const assets = JSON.stringify(["velella-ebb-1.2.3.tgz", "ebb-conformance-1.2.3.tar.gz"]);
  const result = await run(["verify", "owner/repo", "v1.2.3"], { FAKE_ASSETS: assets });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /Missing release signatures or assets/);
  assert.ok(!result.commands.some((line) => line.startsWith("gh release download")));
});

test("a failing verifier fails the run", async () => {
  const assets = JSON.stringify(signed(["ebb-data-2026.12.04.json", "release-log.jsonl"]));
  const result = await run(["verify", "owner/repo", "data-v2026.12.04"], {
    FAKE_ASSETS: assets,
    FAKE_COSIGN_EXIT: "1",
  });
  assert.equal(result.status, 1);
});

test("the legacy cutoff modes are fixed and verify the pinned originals", async () => {
  const extra = await run(["check-cutoff", "owner/repo"]);
  assert.equal(extra.status, 1);
  assert.match(extra.stderr, /legacy cutoff release is fixed/);

  for (const mode of ["check-cutoff", "append-cutoff"]) {
    const result = await run([mode]);
    assert.equal(result.status, 1, mode);
    assert.match(result.stderr, /Downloaded content differs from original GitHub digest/);
    assert.ok(
      result.commands.some((line) => line.startsWith("gh api repos/velella-sh/ebb/releases/tags/cutoff-2026-12-04")),
    );
    assert.ok(result.commands.some((line) => line.startsWith("gh release download cutoff-2026-12-04")));
  }
});

test("verifyCutoffOriginals checks digests and the checksum list", async () => {
  const dir = await mkdtemp(join(tmpdir(), "ebb-cutoff-originals-"));
  try {
    await writeFile(join(dir, "SHA256SUMS"), "x");
    await writeFile(join(dir, "cutoff-questions.json"), "x");
    await writeFile(join(dir, "cutoff-raw-openai-gpt-4.1-mini-2025-04-14.json"), "x");
    assert.throws(() => verifyCutoffOriginals(dir), /differs from original GitHub digest/);
    assert.throws(() => verifyCutoffOriginals(join(dir, "missing")), /ENOENT/);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
});

test("cutoffPlan refuses a changed release identity, assets or digests", async () => {
  const base = JSON.parse(
    await readFile("tests/scorecard/fixtures/december-2026-cutoff-assets.json", "utf8"),
  ) as Parameters<typeof cutoffPlan>[0];
  const copy = () => structuredClone(base);
  for (const change of [{ id: 1 }, { tag_name: "cutoff-2026-01-01" }, { draft: true }, { prerelease: true }]) {
    assert.throws(() => cutoffPlan({ ...copy(), ...change }), /identity changed/);
  }
  const extra = copy();
  extra.assets.push({ id: 99, name: "surprise.json", digest: "sha256:00" });
  assert.throws(() => cutoffPlan(extra), /Unexpected or repeated/);
  const repeated = copy();
  repeated.assets.push({ ...repeated.assets[0]! });
  assert.throws(() => cutoffPlan(repeated), /Unexpected or repeated/);
  const changed = copy();
  changed.assets[0]!.digest = "sha256:00";
  assert.throws(() => cutoffPlan(changed), /Original release metadata changed/);
  const missingDigest = copy();
  const name = missingDigest.assets[0]!.name;
  missingDigest.assets.push({ id: 100, name: `${name}.sigstore.json`, digest: "bad" });
  assert.throws(() => cutoffPlan(missingDigest), /Missing GitHub digest/);
});
