import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";

const repo = "velella-sh/ebb";
const day = process.env.EBB_REPO_SCAN_PUBLIC_DAY;
const built = process.env.EBB_REPO_SCAN_BUILT_PAGE;
const toolDirectory = process.env.EBB_REPO_SCAN_VERIFIED_TOOLS;

test("the published report, signed raw data and independent rerun agree", {
  skip: !day || !built || !toolDirectory,
  timeout: 90 * 60 * 1000,
}, async () => {
  assert.match(day!, /^\d{4}-\d{2}-\d{2}$/u);
  const dir = mkdtempSync(join(tmpdir(), "ebb-repo-scan-public-"));
  try {
    execFileSync("gh", [
      "release",
      "download",
      `repo-scan-${day}`,
      "--repo",
      repo,
      "--dir",
      dir,
      "--pattern",
      "repo-scan.tar.gz*",
      "--pattern",
      "SHA256SUMS*",
    ]);
    const identity = process.env.EBB_REPO_SCAN_SIGNING_REF ?? "refs/heads/main";
    assert.match(identity, /^refs\/heads\/(?:main|codex\/1278-repo-scan-report)$/u);
    for (const asset of ["repo-scan.tar.gz", "SHA256SUMS"]) {
      execFileSync(
        "cosign",
        [
          "verify-blob",
          "--bundle",
          `${asset}.sigstore.json`,
          "--certificate-oidc-issuer",
          "https://token.actions.githubusercontent.com",
          "--certificate-identity",
          `https://github.com/${repo}/.github/workflows/repo-scan.yml@${identity}`,
          asset,
        ],
        { cwd: dir },
      );
    }
    execFileSync("shasum", ["-a", "256", "--check", "SHA256SUMS"], { cwd: dir });
    execFileSync("tar", ["-xzf", "repo-scan.tar.gz"], { cwd: dir });
    const raw = join(dir, "raw");
    const lock = join(raw, "syft.lock.json");
    execFileSync(
      "bash",
      ["tools/repo-scan/run.sh", join(raw, "repos.json"), toolDirectory!, day!, join(dir, "rerun")],
      {
        env: { ...process.env, EBB_REPO_SCAN_LOCK: lock },
      },
    );
    const rerun = join(dir, "rerun", "results.jsonl");
    assert.deepEqual(readFileSync(rerun), readFileSync(join(raw, "results.jsonl")));
    const out = join(dir, "recomputed");
    execFileSync(process.execPath, [
      "dist/tools/repo-scan/report.js",
      rerun,
      lock,
      out,
      day!,
      join(raw, "reviews.json"),
    ]);
    for (const file of ["summary.json", "sample.json"]) {
      assert.deepEqual(readFileSync(join(out, file)), readFileSync(join(raw, file)));
    }
    assert.deepEqual(readFileSync(join(out, "repo-scan-report.md")), readFileSync("docs/repo-scan-report.md"));
    const response = await fetch("https://velella.sh/ebb/repo-scan-report/", { cache: "no-store" });
    assert.equal(response.status, 200);
    assert.deepEqual(await response.text(), readFileSync(built!, "utf8"));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
