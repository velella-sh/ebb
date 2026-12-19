import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test, describe } from "node:test";
import {
  cutoffPlan,
  planRelease,
  readAssetChecksums,
  verifyCutoffOriginals,
} from "../../tools/scorecard/release-signatures.js";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmod, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";

const snapshots = JSON.parse(readFileSync("tests/scorecard/fixtures/december-2026-releases.json", "utf8")) as {
  tag: string;
  assets: string[];
}[];

function release(tag: string) {
  const listing = snapshots.find((entry) => entry.tag === tag);
  assert.ok(listing);
  return listing.assets;
}

test("recorded data and software release assets have expected signatures", () => {
  const data = planRelease("data-v2026.12.04", release("data-v2026.12.04"));
  assert.deepEqual(data, {
    kind: "data",
    assets: ["DATASET-SHA256SUMS", "ebb-data-2026.12.04.json", "release-log.jsonl"],
    missing: [],
  });
  const software = planRelease("v0.2.1", release("v0.2.1"));
  assert.deepEqual(software.missing, []);
  assert.ok(software.assets.includes("velella-ebb-0.2.1.tgz"));
  assert.ok(!software.assets.includes("ebb-conformance-0.2.1.tar.gz"));
  assert.ok(planRelease("v0.2.2", []).missing.includes("ebb-conformance-0.2.2.tar.gz"));
  assert.ok(planRelease("v0.2.2-rc.1+build.2", []).assets.includes("velella-ebb-0.2.2-rc.1+build.2.tgz"));
  assert.ok(planRelease("v0.2.0", []).missing.includes("velella-ebb-0.2.0.tgz"));
  const orphan = planRelease("v0.2.1", [...release("v0.2.1"), "extra.json.sigstore.json"]);
  assert.deepEqual(orphan.missing, ["extra.json"]);
});

test("the recorded cutoff release is missing three signatures", () => {
  const tag = "cutoff-2026-12-04";
  const listing = release(tag);
  const before = planRelease(tag, listing);
  assert.equal(before.assets.length, 3);
  assert.equal(before.missing.length, 3);
  assert.ok(before.missing.includes("SHA256SUMS.sigstore.json"));
  assert.deepEqual(planRelease(tag, [...listing, ...before.missing]).missing, []);
  assert.throws(() => planRelease(tag, [...listing, "../escape"]), /invalid asset name/);
});

test("strict checksum rows reject path components and duplicates", () => {
  const row = `${"a".repeat(64)}  fixture.json`;
  assert.deepEqual([...readAssetChecksums(row)], [["fixture.json", "a".repeat(64)]]);
  assert.throws(() => readAssetChecksums(`${row}\n${row}`), /invalid or repeated/);
  assert.throws(() => readAssetChecksums(row.replace("fixture", "../fixture")), /invalid or repeated/);
});

const original = JSON.parse(
  readFileSync("tests/scorecard/fixtures/december-2026-cutoff-assets.json", "utf8"),
) as Parameters<typeof cutoffPlan>[0];

test("legacy cutoff signing appends only the three pinned originals and then has nothing to append", () => {
  const plan = cutoffPlan(original);
  assert.equal(plan.pending.length, 3);
  assert.deepEqual(plan.signed, []);
  const bundles = plan.pending.map((name, index) => ({
    id: index + 10,
    name: `${name}.sigstore.json`,
    digest: `sha256:${"a".repeat(64)}`,
  }));
  assert.deepEqual(cutoffPlan({ ...original, assets: [...original.assets, ...bundles] }), {
    signed: plan.pending,
    pending: [],
  });
  assert.throws(() => cutoffPlan({ ...original, id: original.id + 1 }), /identity changed/);
  const replaced = original.assets.map((asset) => ({ ...asset, id: asset.id + 1 }));
  assert.throws(() => cutoffPlan({ ...original, assets: replaced }), /metadata changed/);
  const tampered = original.assets.map((asset) => ({ ...asset, digest: `sha256:${"0".repeat(64)}` }));
  assert.throws(() => cutoffPlan({ ...original, assets: tampered }), /metadata changed/);
  assert.throws(() => cutoffPlan({ ...original, assets: [...original.assets, ...bundles, ...bundles] }), /repeated/);
  assert.throws(
    () =>
      cutoffPlan({ ...original, assets: [...original.assets, ...bundles.map((asset) => ({ ...asset, digest: "" }))] }),
    /Missing GitHub digest/,
  );
});

describe("release signatures cli scenarios", () => {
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
});

describe("release signatures edge cases", () => {
  const tool = resolve("dist/tools/scorecard/release-signatures.js");
  const names = ["SHA256SUMS", "cutoff-questions.json", "cutoff-raw-openai-gpt-4.1-mini-2025-04-14.json"];
  const bundle = (name: string) => `${name}.sigstore.json`;

  // The pinned originals cannot be reproduced offline, so the preload stands in for the downloaded files and their
  // SHA-256 results. Everything after the digest comparison (cosign, the GitHub API, the upload) runs unchanged.
  const preload = `import { createRequire, syncBuiltinESMExports } from "node:module";
const require = createRequire(import.meta.url);
const fs = require("node:fs");
const crypto = require("node:crypto");
const pinned = {
  SHA256SUMS: "f29ff0decf5a4d1243822b79c214e37462a5910feffbdf22b0f12853c49dde5a",
  "cutoff-questions.json": "d51e386ff1c05e3d25d955e03951c01aed12773e1ce72ec1b156801359d054f9",
  "cutoff-raw-openai-gpt-4.1-mini-2025-04-14.json": "e635387c20d910db530e4522316fbc627a4660b773407d568d0f0c24c435e30d",
};
const sums = Object.entries(pinned).filter(([name]) => name !== "SHA256SUMS").map(([name, digest]) => digest + "  " + name).join("\\n") + "\\n";
const read = fs.readFileSync;
fs.readFileSync = (path, options) => {
  const name = String(path).split("/").at(-1);
  if (name in pinned) return options ? (name === "SHA256SUMS" ? sums : "stub") : Buffer.from("PINNED:" + name);
  if (name.endsWith(".sigstore.json")) return "bundle:" + name;
  return read(path, options);
};
const create = crypto.createHash;
crypto.createHash = (algorithm) => {
  const real = create(algorithm);
  let forced;
  const wrapper = {
    update(data) {
      const text = Buffer.isBuffer(data) ? data.toString() : String(data);
      if (text.startsWith("PINNED:")) forced = pinned[text.slice(7)];
      real.update(data);
      return wrapper;
    },
    digest: (encoding) => (forced && encoding === "hex" ? forced : real.digest(encoding)),
  };
  return wrapper;
};
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  fs.appendFileSync(process.env.FAKE_MARK, "upload " + url.searchParams.get("name") + " " + url.pathname + " " + init.method + " " + init.headers.authorization + "\\n");
  const name = url.searchParams.get("name");
  const digest = process.env.STUB_BAD_DIGEST ? "sha256:" + "0".repeat(64) : "sha256:" + create("sha256").update(init.body).digest("hex");
  return new Response(JSON.stringify({ id: 1, name, digest }), { status: Number(process.env.STUB_STATUS ?? 201) });
};
syncBuiltinESMExports();
`;

  const fakeGh = `#!/usr/bin/env node
const fs = require("fs");
const a = process.argv.slice(2);
fs.appendFileSync(process.env.FAKE_LOG, "gh " + a.join(" ") + "\\n");
if (a[0] === "api") {
  const counter = process.env.FAKE_LOG + ".calls";
  const calls = (fs.existsSync(counter) ? Number(fs.readFileSync(counter, "utf8")) : 0) + 1;
  fs.writeFileSync(counter, String(calls));
  const switched = calls >= Number(process.env.FAKE_SWITCH_AT ?? 1000);
  const release = JSON.parse(fs.readFileSync(switched ? process.env.FAKE_API_AFTER : process.env.FAKE_API, "utf8"));
  if (!process.env.FAKE_NEVER_SIGNED) {
    for (const line of fs.readFileSync(process.env.FAKE_MARK, "utf8").split("\\n")) {
      const name = line.split(" ")[1];
      if (name) release.assets.push({ id: 700 + release.assets.length, name, digest: "sha256:" + "c".repeat(64) });
    }
  }
  console.log(JSON.stringify(release));
}
`;
  const fakeCosign = `#!/usr/bin/env node
require("fs").appendFileSync(process.env.FAKE_LOG, "cosign " + process.argv.slice(2).join(" ") + "\\n");
`;

  let bin: string;
  let work: string;
  let counter = 0;
  type Release = { assets: { id: number; name: string; digest: string }[] };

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
    await writeFile(join(work, "preload.mjs"), preload);
  });

  after(async () => {
    await rm(bin, { recursive: true, force: true });
    await rm(work, { recursive: true, force: true });
  });

  async function release(signed: string[]) {
    const base = JSON.parse(
      await readFile("tests/scorecard/fixtures/december-2026-cutoff-assets.json", "utf8"),
    ) as Release;
    base.assets.push(
      ...signed.map((name, id) => ({ id: 900 + id, name: bundle(name), digest: `sha256:${"c".repeat(64)}` })),
    );
    const file = join(work, `release-${counter++}.json`);
    await writeFile(file, JSON.stringify(base));
    return file;
  }

  const appendEnv = {
    GITHUB_REPOSITORY: "velella-sh/ebb",
    GITHUB_REF: "refs/heads/main",
    GITHUB_EVENT_NAME: "workflow_dispatch",
    GITHUB_WORKFLOW_REF: "velella-sh/ebb/.github/workflows/sign-release-assets.yml@refs/heads/main",
    GH_TOKEN: "token-value",
  };

  async function run(mode: string, files: { before: string; after?: string }, env: Record<string, string> = {}) {
    const id = counter++;
    const log = join(work, `log-${id}.txt`);
    const mark = join(work, `mark-${id}.txt`);
    await writeFile(log, "");
    await writeFile(mark, "");
    const result = spawnSync(process.execPath, ["--import", join(work, "preload.mjs"), tool, mode], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${bin}${delimiter}${process.env.PATH ?? ""}`,
        FAKE_LOG: log,
        FAKE_MARK: mark,
        FAKE_API: files.before,
        FAKE_API_AFTER: files.after ?? files.before,
        ...env,
      },
    });
    const lines = async (file: string) => (await readFile(file, "utf8")).trim().split("\n").filter(Boolean);
    return { ...result, commands: await lines(log), uploads: await lines(mark) };
  }

  test("check-cutoff verifies the pinned originals and every existing signature bundle", async () => {
    const none = await run("check-cutoff", { before: await release([]) });
    assert.equal(none.status, 0, none.stderr);
    assert.match(none.stdout, /Verified 3 original assets and 0 existing signatures\./);
    assert.equal(none.commands.filter((line) => line.startsWith("cosign")).length, 0);

    const some = await run("check-cutoff", { before: await release([names[1]!, names[2]!]) });
    assert.equal(some.status, 0, some.stderr);
    assert.match(some.stdout, /Verified 3 original assets and 2 existing signatures\./);
    const verified = some.commands.filter((line) => line.startsWith("cosign verify-blob"));
    assert.equal(verified.length, 2);
    assert.ok(verified.every((line) => line.includes("sign-release-assets.yml@refs/heads/main")));
    assert.ok(
      verified.every((line) =>
        /--certificate-oidc-issuer\s+https:\/\/token\.actions\.githubusercontent\.com(\s|$)/.test(line),
      ),
    );
    assert.ok(some.commands.some((line) => line.includes(`--pattern ${bundle(names[1]!)}`)));
  });

  test("append-cutoff with nothing pending changes nothing", async () => {
    const complete = await release(names);
    const result = await run("append-cutoff", { before: complete });
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Verified 3 original assets and 3 existing signatures\./);
    assert.deepEqual(result.uploads, []);
  });

  test("appending is refused outside the exact manual main workflow", async () => {
    const files = { before: await release([]) };
    for (const change of [
      { GITHUB_REPOSITORY: "someone/fork" },
      { GITHUB_REF: "refs/heads/topic" },
      { GITHUB_EVENT_NAME: "push" },
      { GITHUB_WORKFLOW_REF: "velella-sh/ebb/.github/workflows/other.yml@refs/heads/main" },
      { GH_TOKEN: "" },
    ]) {
      const result = await run("append-cutoff", files, { ...appendEnv, ...change });
      assert.equal(result.status, 1, JSON.stringify(change));
      assert.match(result.stderr, /Appending is permitted only from the repository's exact manual main workflow/);
      assert.deepEqual(result.uploads, []);
      assert.equal(result.commands.filter((line) => line.startsWith("cosign sign-blob")).length, 0);
    }
  });

  test("append-cutoff signs, verifies and uploads each pending bundle as the workflow", async () => {
    const files = { before: await release([]), after: await release(names) };
    const result = await run("append-cutoff", files, appendEnv);
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /Appended 3 verified signature bundles\./);
    const signed = result.commands.filter((line) => line.startsWith("cosign sign-blob"));
    assert.deepEqual(
      signed,
      names.map((name) => `cosign sign-blob --yes --bundle ${bundle(name)} ${name}`),
    );
    assert.equal(result.commands.filter((line) => line.startsWith("cosign verify-blob")).length, 3);
    assert.deepEqual(
      result.uploads,
      names.map(
        (name) => `upload ${bundle(name)} /repos/velella-sh/ebb/releases/469641479/assets POST Bearer token-value`,
      ),
    );
  });

  test("append-cutoff stops on rejected uploads, wrong bytes, collisions and unsigned leftovers", async () => {
    const files = { before: await release([]), after: await release(names) };
    const rejected = await run("append-cutoff", files, { ...appendEnv, STUB_STATUS: "422" });
    assert.equal(rejected.status, 1);
    assert.match(
      rejected.stderr,
      /GitHub did not append cutoff-questions\.json\.sigstore\.json|GitHub did not append SHA256SUMS\.sigstore\.json \(HTTP 422\)/,
    );

    const wrong = await run("append-cutoff", files, { ...appendEnv, STUB_BAD_DIGEST: "1" });
    assert.equal(wrong.status, 1);
    assert.match(wrong.stderr, /GitHub did not confirm the expected bytes for SHA256SUMS\.sigstore\.json/);

    const collision = await run("append-cutoff", files, { ...appendEnv, FAKE_SWITCH_AT: "2" });
    assert.equal(collision.status, 1);
    assert.match(collision.stderr, /Release asset collision for SHA256SUMS\.sigstore\.json/);
    assert.deepEqual(collision.uploads, []);

    const never = await run("append-cutoff", { before: files.before }, { ...appendEnv, FAKE_NEVER_SIGNED: "1" });
    assert.equal(never.status, 1);
    assert.match(never.stderr, /The cutoff release is still missing signature bundles/);
    assert.equal(never.uploads.length, 3);
  });
});
