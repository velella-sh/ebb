import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const suffix = ".sigstore.json";
const issuer = "https://token.actions.githubusercontent.com";
const safeAsset = /^[a-zA-Z0-9][a-zA-Z0-9._+-]*$/;
const safeRepository = /^[a-zA-Z0-9][a-zA-Z0-9-]*\/[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const dataTag = /^data-v\d{4}\.\d{2}\.\d{2}(?:\.[1-9]\d*)?$/;
const cutoffTag = /^cutoff-\d{4}-\d{2}-\d{2}$/;
const scanTag = /^repo-scan-\d{4}-\d{2}-\d{2}$/;
const softwareTag = /^v\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?(?:\+[a-zA-Z0-9.-]+)?$/;

type Kind = "data" | "software" | "cutoff" | "repo-scan";

export interface ReleasePlan {
  kind: Kind;
  assets: string[];
  missing: string[];
}

export function planRelease(tag: string, listing: string[]): ReleasePlan {
  if (!listing.every((name) => safeAsset.test(name))) throw new Error("Release contains an invalid asset name");
  const available = new Set(listing);
  let kind: Kind;
  let required: string[];
  if (dataTag.test(tag)) {
    kind = "data";
    required = [`ebb-data-${tag.slice(6)}.json`, "release-log.jsonl"];
    if (available.has("DATASET-SHA256SUMS")) required.push("DATASET-SHA256SUMS");
  } else if (softwareTag.test(tag)) {
    kind = "software";
    const version = tag.slice(1);
    required = [`velella-ebb-${version}.tgz`, `ebb-conformance-${version}.tar.gz`];
  } else if (cutoffTag.test(tag) || scanTag.test(tag)) {
    kind = tag.startsWith("cutoff") ? "cutoff" : "repo-scan";
    required = ["SHA256SUMS", ...listing.filter((name) => name !== "SHA256SUMS" && !name.endsWith(suffix))];
    if (required.length === 1) throw new Error(`${tag} has no report payloads`);
  } else {
    throw new Error(`Unknown release signing policy for ${tag}`);
  }
  const assets = [
    ...new Set([
      ...required,
      ...listing.filter((name) => name.endsWith(suffix)).map((name) => name.slice(0, -suffix.length)),
    ]),
  ].sort();
  const missing = assets.flatMap((name) => [name, `${name}${suffix}`]).filter((name) => !available.has(name));
  return { kind, assets, missing };
}

export function readAssetChecksums(text: string): Map<string, string> {
  const assets = new Map<string, string>();
  for (const line of text.trim().split("\n")) {
    const match = /^([a-f0-9]{64}) [ *]([a-zA-Z0-9][a-zA-Z0-9._+-]*)$/.exec(line);
    if (!match?.[1] || !match[2] || assets.has(match[2]))
      throw new Error("Release checksum list contains an invalid or repeated asset");
    assets.set(match[2], match[1]);
  }
  return assets;
}

function command(file: string, args: string[], cwd?: string): string {
  return execFileSync(file, args, { cwd, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
}

function checksum(cwd: string, name: string, expected: string): void {
  const actual = createHash("sha256")
    .update(readFileSync(join(cwd, name)))
    .digest("hex");
  if (actual !== expected) throw new Error(`SHA-256 mismatch for ${name}`);
}

function releaseAssets(repo: string, tag: string): string[] {
  const result = command("gh", ["release", "view", tag, "--repo", repo, "--json", "assets"]);
  return (JSON.parse(result) as { assets: { name: string }[] }).assets.map(({ name }) => name);
}

function download(repo: string, tag: string, cwd: string, assets: string[]): void {
  command("gh", ["release", "download", tag, "--repo", repo, ...assets.flatMap((name) => ["--pattern", name])], cwd);
}

function escaped(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function verifyBlob(repo: string, tag: string, kind: Kind, cwd: string, name: string): void {
  const prefix = `https://github.com/${repo}/.github/workflows/`;
  const mainOrTag = `refs/(?:heads/main|tags/${escaped(tag)})`;
  const identity =
    kind === "data"
      ? `${escaped(prefix + "data-release.yml@")}(${mainOrTag})`
      : kind === "cutoff"
        ? `${escaped(prefix)}(?:cutoff-record|sign-release-assets)\\.yml@refs/heads/main`
        : `${escaped(prefix + "repo-scan.yml@")}(${mainOrTag})`;
  command(
    "cosign",
    [
      "verify-blob",
      "--bundle",
      `${name}${suffix}`,
      "--certificate-identity-regexp",
      `^${identity}$`,
      "--certificate-oidc-issuer",
      issuer,
      name,
    ],
    cwd,
  );
}

function verifyRelease(repo: string, tag: string, cwd: string, listing: string[]): void {
  const plan = planRelease(tag, listing);
  if (plan.missing.length) throw new Error(`Missing release signatures or assets: ${plan.missing.join(", ")}`);
  download(
    repo,
    tag,
    cwd,
    plan.assets.flatMap((name) => [name, `${name}${suffix}`]),
  );
  for (const name of plan.assets) {
    if (plan.kind === "software") {
      const workflow = name.startsWith("ebb-conformance-") ? "conformance-asset.yml" : "release.yml";
      command(
        "gh",
        [
          "attestation",
          "verify",
          name,
          "--bundle",
          `${name}${suffix}`,
          "--repo",
          repo,
          "--source-ref",
          `refs/tags/${tag}`,
          "--signer-workflow",
          `${repo}/.github/workflows/${workflow}`,
        ],
        cwd,
      );
    } else {
      verifyBlob(repo, tag, plan.kind, cwd, name);
    }
  }
  if (plan.kind === "cutoff" || plan.kind === "repo-scan") {
    const hashes = readAssetChecksums(readFileSync(join(cwd, "SHA256SUMS"), "utf8"));
    const payloads = plan.assets.filter((name) => name !== "SHA256SUMS");
    if (payloads.length !== hashes.size || payloads.some((name) => !hashes.has(name))) {
      throw new Error("Signed checksum list does not describe the published report payloads");
    }
    for (const [name, digest] of hashes) checksum(cwd, name, digest);
  }
  console.log(`${tag}: verified ${plan.assets.length} signed assets`);
}

function signExistingCutoff(repo: string, tag: string, cwd: string, listing: string[]): void {
  if (!cutoffTag.test(tag)) throw new Error("Only cutoff-YYYY-MM-DD releases can be signed retroactively");
  const plan = planRelease(tag, listing);
  if (plan.assets.some((name) => !listing.includes(name)))
    throw new Error("The existing release is missing a payload or checksum list");
  download(repo, tag, cwd, plan.assets);
  const hashes = readAssetChecksums(readFileSync(join(cwd, "SHA256SUMS"), "utf8"));
  if (
    plan.assets.length !== hashes.size + 1 ||
    plan.assets.some((name) => name !== "SHA256SUMS" && !hashes.has(name))
  ) {
    throw new Error("Existing checksum list does not describe the release payloads");
  }
  for (const [name, digest] of hashes) checksum(cwd, name, digest);
  const existing = plan.assets.filter((name) => listing.includes(`${name}${suffix}`));
  if (existing.length)
    download(
      repo,
      tag,
      cwd,
      existing.map((name) => `${name}${suffix}`),
    );
  for (const name of existing) verifyBlob(repo, tag, "cutoff", cwd, name);
  const pending = plan.assets.filter((name) => !existing.includes(name));
  for (const name of pending) {
    command("cosign", ["sign-blob", "--yes", "--bundle", `${name}${suffix}`, name], cwd);
    verifyBlob(repo, tag, "cutoff", cwd, name);
  }
  if (pending.length)
    command("gh", ["release", "upload", tag, "--repo", repo, ...pending.map((name) => `${name}${suffix}`)], cwd);
}

function main(): void {
  const [mode, repo, tag] = process.argv.slice(2);
  if (
    (mode !== "verify" && mode !== "sign-cutoff") ||
    !repo ||
    !safeRepository.test(repo) ||
    !tag ||
    ![dataTag, cutoffTag, scanTag, softwareTag].some((pattern) => pattern.test(tag))
  ) {
    throw new Error("Usage: release-signatures.ts verify | sign-cutoff <owner/repo> <release tag>");
  }
  const scratch = mkdtempSync(join(tmpdir(), "ebb-release-signatures-"));
  try {
    const listing = releaseAssets(repo, tag);
    if (mode === "verify") verifyRelease(repo, tag, scratch, listing);
    else signExistingCutoff(repo, tag, scratch, listing);
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  }
}
