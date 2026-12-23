// Install and verify the report's pinned inputs in a dedicated directory.
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import { installEbb } from "../ci-pins/install-ebb.ts";
import { capture, check, run, sha256 } from "../process/exec.ts";

const [toolDirectory, lockArgument] = process.argv.slice(2);
check(toolDirectory, "Usage: prepare.ts <absolute tool directory> [lock file | --fixture-tools-only]");
const defaultLock = fileURLToPath(new URL("./syft.lock.json", import.meta.url));
const fixtures = lockArgument === "--fixture-tools-only";
const lock = JSON.parse(readFileSync(fixtures || !lockArgument ? defaultLock : lockArgument, "utf8"));
if (!isAbsolute(toolDirectory)) {
  console.error("Use an absolute tool directory.");
  process.exit(2);
}
mkdirSync(toolDirectory, { recursive: true });
const platform = process.platform === "darwin" ? "darwin_arm64" : "linux_amd64";
const { syftVersion, ebbVersion, ebbIntegrity, dataVersion, dataSha256, archives } = lock;
const syftCheck = archives[platform];
check(syftVersion && syftCheck && ebbVersion && ebbIntegrity && dataVersion && dataSha256, "Incomplete lock file.");
const archive = `syft_${syftVersion}_${platform}.tar.gz`;
const bundle = `ebb-data-${dataVersion}.json`;
const stage = mkdtempSync(join(tmpdir(), "ebb-repo-scan-"));
try {
  run("curl", [
    "--fail",
    "--silent",
    "--show-error",
    "--location",
    "--retry",
    "2",
    `https://github.com/anchore/syft/releases/download/v${syftVersion}/${archive}`,
    "--output",
    join(stage, archive),
  ]);
  check(sha256(join(stage, archive)) === syftCheck, "Pinned Syft archive SHA-256 does not match");
  run("tar", ["-xzf", join(stage, archive), "-C", toolDirectory, "syft"]);

  const tgz = capture("npm", [
    "pack",
    `@velella/ebb@${ebbVersion}`,
    "--ignore-scripts",
    "--pack-destination",
    stage,
    "--silent",
  ]);
  const actual = `sha512-${createHash("sha512")
    .update(readFileSync(join(stage, tgz)))
    .digest("base64")}`;
  check(actual === ebbIntegrity, "Pinned Ebb package SHA-512 does not match");
  installEbb(join(stage, tgz), undefined, toolDirectory);
  if (fixtures) {
    console.log("Prepared tools for fixture-only scans with bundled Ebb data.");
  } else {
    run("gh", [
      "release",
      "download",
      `data-v${dataVersion}`,
      "--repo",
      "velella-sh/ebb",
      "--pattern",
      `${bundle}*`,
      "--pattern",
      "release-log.jsonl*",
      "--pattern",
      "SHA256SUMS",
      "--dir",
      stage,
    ]);
    const wanted = [bundle, `${bundle}.sigstore.json`, "release-log.jsonl", "release-log.jsonl.sigstore.json"];
    const sums = readFileSync(join(stage, "SHA256SUMS"), "utf8")
      .split("\n")
      .filter((line) => wanted.includes(line.trim().split(/\s+/u)[1] ?? ""));
    run("shasum", ["-a", "256", "--check"], {
      cwd: stage,
      input: `${sums.join("\n")}\n`,
      stdio: ["pipe", "inherit", "inherit"],
    });
    check(sha256(join(stage, bundle)) === dataSha256, "Pinned data bundle SHA-256 does not match");
    const identity = String.raw`^https://github\.com/velella-sh/ebb/\.github/workflows/data-release\.yml@refs/(?:tags/data-v\d{4}\.\d{2}\.\d{2}(?:\.\d+)?|heads/main)$`;
    for (const artifact of [bundle, "release-log.jsonl"]) {
      run(
        "cosign",
        [
          "verify-blob",
          "--bundle",
          `${artifact}.sigstore.json`,
          "--certificate-oidc-issuer",
          "https://token.actions.githubusercontent.com",
          "--certificate-identity-regexp",
          identity,
          artifact,
        ],
        { cwd: stage },
      );
    }
    const logged = readFileSync(join(stage, "release-log.jsonl"), "utf8")
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line))
      .some((entry) => entry.version === dataVersion && entry.bundleSha256 === `sha256:${dataSha256}`);
    check(logged, "The release log does not record the pinned bundle.");

    const env: NodeJS.ProcessEnv = { ...process.env, EBB_DATA_DIR: join(toolDirectory, "cache") };
    const ebb = join(toolDirectory, "node_modules/.bin/ebb");
    const pinModule = fileURLToPath(new URL("./pin-data.ts", import.meta.url));
    capture(ebb, ["update", "--offline", "--from", join(stage, bundle), "--data-version", dataVersion, "--json"], {
      env,
    });
    const status = JSON.parse(
      capture(
        "node",
        ["--experimental-strip-types", "--import", pinModule, ebb, "data-status", "--offline", "--json"],
        {
          env: { ...env, EBB_SCAN_DATA_VERSION: dataVersion },
        },
      ),
    );
    check(
      status.source === "pinned" && status.version === dataVersion,
      `The pinned Ebb CLI did not activate signed data ${dataVersion}. Stop before scanning.`,
    );
  }
} finally {
  rmSync(stage, { recursive: true, force: true });
}
