import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";

const suffix = ".sigstore.json";
const provenance = `release-provenance${suffix}`;
const envelope = "release-provenance.intoto.jsonl";
const issuer = "https://token.actions.githubusercontent.com";
const conformanceRecovery = "https://velella.sh/ebb/attestations/conformance-recovery/v1";
const safeAsset = /^[a-zA-Z0-9][a-zA-Z0-9._+-]*$/;
const safeRepository = /^[a-zA-Z0-9][a-zA-Z0-9-]*\/[a-zA-Z0-9][a-zA-Z0-9._-]*$/;
const dataTag = /^data-v\d{4}\.\d{2}\.\d{2}(?:\.[1-9]\d*)?$/;
const cutoffTag = /^cutoff-\d{4}-\d{2}-\d{2}$/;
const scanTag = /^repo-scan-\d{4}-\d{2}-\d{2}$/;
const softwareTag = /^v\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?(?:\+[a-zA-Z0-9.-]+)?$/;
const rustTag = /^rust-v\d+\.\d+\.\d+(?:-[a-zA-Z0-9.-]+)?$/;

// v0.2.1 shipped before conformance-asset.yml attested its archive; a hand-uploaded stub there can never verify.
const unattestedConformance = new Set(["0.2.0", "0.2.1"]);

type Kind = "data" | "software" | "rust" | "cutoff" | "repo-scan";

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
    required = [`velella-ebb-${version}.tgz`];
    if (!unattestedConformance.has(version)) required.push(`ebb-conformance-${version}.tar.gz`);
  } else if (cutoffTag.test(tag) || scanTag.test(tag) || rustTag.test(tag)) {
    kind = tag.startsWith("cutoff") ? "cutoff" : tag.startsWith("rust") ? "rust" : "repo-scan";
    required = [
      "SHA256SUMS",
      ...listing.filter((name) => name !== "SHA256SUMS" && name !== envelope && !name.endsWith(suffix)),
    ];
    if (required.length === 1) throw new Error(`${tag} has no report payloads`);
  } else {
    throw new Error(`Unknown release signing policy for ${tag}`);
  }
  const skipped =
    kind === "software" && unattestedConformance.has(tag.slice(1)) ? `ebb-conformance-${tag.slice(1)}.tar.gz` : "";
  const assets = [
    ...new Set([
      ...required,
      ...listing
        .filter((name) => name !== provenance && name.endsWith(suffix))
        .map((name) => name.slice(0, -suffix.length)),
    ]),
  ]
    .filter((name) => name !== skipped)
    .sort();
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
  // The first scan was signed before its publication workflow was merged.
  const firstScan = repo === "velella-sh/ebb" && tag === "repo-scan-2026-12-05";
  const identity = firstScan
    ? escaped(prefix + "repo-scan.yml@refs/heads/codex/1278-full-report")
    : kind === "data"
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
      ...(firstScan ? ["--certificate-github-workflow-sha", "a1b24aebc58f6215790d5082abae4034a96022fd"] : []),
      name,
    ],
    cwd,
  );
}

function verifyRelease(repo: string, tag: string, cwd: string, listing: string[], strict: boolean): void {
  const plan = planRelease(tag, listing);
  if (plan.missing.length) throw new Error(`Missing release signatures or assets: ${plan.missing.join(", ")}`);
  download(
    repo,
    tag,
    cwd,
    plan.assets.flatMap((name) => [name, `${name}${suffix}`]),
  );
  for (const name of plan.assets) {
    if (plan.kind === "software" || plan.kind === "rust") {
      verifySoftwareAsset(repo, tag, cwd, name);
    } else {
      verifyBlob(repo, tag, plan.kind, cwd, name);
    }
  }
  if (plan.kind === "cutoff" || plan.kind === "repo-scan" || plan.kind === "rust") {
    const hashes = readAssetChecksums(readFileSync(join(cwd, "SHA256SUMS"), "utf8"));
    const payloads = plan.assets.filter((name) => name !== "SHA256SUMS");
    if (payloads.length !== hashes.size || payloads.some((name) => !hashes.has(name))) {
      throw new Error("Signed checksum list does not describe the published report payloads");
    }
    for (const [name, digest] of hashes) checksum(cwd, name, digest);
  }
  if (strict) verifyProvenance(repo, tag, cwd, listing, plan);
  console.log(`${tag}: verified ${plan.assets.length} signed assets`);
}

function verifyProvenance(repo: string, tag: string, cwd: string, listing: string[], plan: ReleasePlan): void {
  const tarball = `velella-ebb-${tag.slice(1)}.tgz`;
  const detached = plan.kind === "software" ? `${tarball}.intoto.jsonl` : envelope;
  const payloads = listing.filter((name) => !name.endsWith(suffix) && name !== detached);
  if (plan.kind === "software") {
    const missing = payloads.filter((name) => !plan.assets.includes(name));
    if (missing.length) throw new Error(`Missing build provenance for ${missing.join(", ")}`);
    if (listing.includes(detached)) verifyEnvelope(repo, tag, cwd, detached, `${tarball}${suffix}`);
    return; // Every software payload already passed its individual attestation check.
  }

  if (!listing.includes(provenance)) throw new Error(`${tag}: no original build provenance was published`);
  const workflow = { data: "data-release", rust: "rust-release", cutoff: "cutoff-record", "repo-scan": "repo-scan" }[
    plan.kind
  ];
  const ref = encodeURIComponent(`refs/tags/${tag}`);
  const commit = command("gh", ["api", `repos/${repo}/commits/${ref}`, "--jq", ".sha"]).trim();
  if (!/^[a-f0-9]{40}$/.test(commit)) throw new Error(`Could not resolve the source commit for ${tag}`);
  download(repo, tag, cwd, [provenance, ...payloads.filter((name) => !plan.assets.includes(name))]);
  for (const name of payloads) {
    command(
      "gh",
      [
        "attestation",
        "verify",
        name,
        "--bundle",
        provenance,
        "--repo",
        repo,
        "--signer-workflow",
        `${repo}/.github/workflows/${workflow}.yml`,
        "--source-digest",
        commit,
      ],
      cwd,
    );
  }
  if (listing.includes(detached)) verifyEnvelope(repo, tag, cwd, detached, provenance);
  console.log(`${tag}: verified build provenance for ${payloads.length} payloads`);
}

function verifyEnvelope(repo: string, tag: string, cwd: string, name: string, bundle: string): void {
  download(repo, tag, cwd, [name]);
  const { dsseEnvelope } = JSON.parse(readFileSync(join(cwd, bundle), "utf8")) as { dsseEnvelope?: object };
  const exported: unknown = JSON.parse(readFileSync(join(cwd, name), "utf8"));
  if (!dsseEnvelope || !isDeepStrictEqual(exported, dsseEnvelope))
    throw new Error(`${name} does not match the verified provenance bundle`);
}

function verifySoftwareAsset(repo: string, tag: string, cwd: string, name: string): void {
  const conformance =
    name === `ebb-conformance-${tag.slice(1)}.tar.gz` || name === `ebb-conformance-${tag.slice(1)}.tar.gz.sha256`;
  const report = name === `release-check-report-${tag.slice(1)}.json`;
  const trivy = name === "ebb-trivy-plugin.tar.gz" || name === "ebb-trivy-plugin.tar.gz.sha256";
  const workflow = rustTag.test(tag)
    ? "rust-release.yml"
    : conformance
      ? "conformance-asset.yml"
      : report
        ? "release-verify.yml"
        : trivy
          ? "trivy-plugin.yml"
          : "release.yml";
  const verify = [
    "attestation",
    "verify",
    name,
    "--bundle",
    `${name}${suffix}`,
    "--repo",
    repo,
    "--signer-workflow",
    `${repo}/.github/workflows/${workflow}`,
  ];
  try {
    command("gh", [...verify, "--source-ref", report ? "refs/heads/main" : `refs/tags/${tag}`], cwd);
    return;
  } catch (error) {
    if (!conformance) throw error;
  }

  const verified = JSON.parse(
    command(
      "gh",
      [...verify, "--source-ref", "refs/heads/main", "--predicate-type", conformanceRecovery, "--format", "json"],
      cwd,
    ),
  ) as { verificationResult: { statement: { predicate: { tag?: string; commit?: string } } } }[];
  const ref = encodeURIComponent(`refs/tags/${tag}`);
  const commit = command("gh", ["api", `repos/${repo}/commits/${ref}`, "--jq", ".sha"]).trim();
  if (
    !/^[a-f0-9]{40}$/.test(commit) ||
    !verified.some(({ verificationResult }) => {
      const { predicate } = verificationResult.statement;
      return predicate.tag === tag && predicate.commit === commit;
    })
  ) {
    throw new Error(`Recovery attestation does not match the release tag ${tag} and its commit`);
  }
}

const cutoffRepo = "velella-sh/ebb";
const legacyCutoffTag = "cutoff-2026-12-04";
const releaseId = 469641479;
const signer = `https://github.com/${cutoffRepo}/.github/workflows/sign-release-assets.yml@refs/heads/main`;

const original = {
  SHA256SUMS: [833704687, "f29ff0decf5a4d1243822b79c214e37462a5910feffbdf22b0f12853c49dde5a"],
  "cutoff-questions.json": [833704691, "d51e386ff1c05e3d25d955e03951c01aed12773e1ce72ec1b156801359d054f9"],
  "cutoff-raw-openai-gpt-4.1-mini-2025-04-14.json": [
    833704688,
    "e635387c20d910db530e4522316fbc627a4660b773407d568d0f0c24c435e30d",
  ],
} as const;
const payloads = Object.keys(original) as (keyof typeof original)[];

interface ReleaseAsset {
  id: number;
  name: string;
  digest: string;
}

interface Release {
  id: number;
  tag_name: string;
  draft: boolean;
  prerelease: boolean;
  assets: ReleaseAsset[];
}

export function cutoffPlan(release: Release) {
  if (release.id !== releaseId || release.tag_name !== legacyCutoffTag || release.draft || release.prerelease) {
    throw new Error("The published cutoff release identity changed");
  }
  const names = release.assets.map(({ name }) => name);
  const assets = new Map(release.assets.map((asset) => [asset.name, asset]));
  const allowed = new Set(payloads.flatMap((name) => [name, `${name}${suffix}`]));
  if (assets.size !== names.length || names.some((name) => !allowed.has(name))) {
    throw new Error("Unexpected or repeated cutoff release asset");
  }
  for (const name of payloads) {
    const asset = assets.get(name);
    const [id, digest] = original[name];
    if (asset?.id !== id || asset.digest !== `sha256:${digest}`)
      throw new Error(`Original release metadata changed for ${name}`);
  }
  const signed = payloads.filter((name) => assets.has(`${name}${suffix}`));
  for (const name of signed) {
    if (!/^sha256:[a-f0-9]{64}$/.test(assets.get(`${name}${suffix}`)?.digest ?? "")) {
      throw new Error(`Missing GitHub digest for ${name}${suffix}`);
    }
  }
  const pending = payloads.filter((name) => !signed.includes(name));
  return { signed, pending };
}

function cutoffRelease(): Release {
  return JSON.parse(command("gh", ["api", `repos/${cutoffRepo}/releases/tags/${legacyCutoffTag}`])) as Release;
}

export function verifyCutoffOriginals(cwd: string): void {
  for (const name of payloads) {
    const digest = createHash("sha256")
      .update(readFileSync(join(cwd, name)))
      .digest("hex");
    if (digest !== original[name][1])
      throw new Error(`Downloaded content differs from original GitHub digest for ${name}`);
  }
  const checksums = readAssetChecksums(readFileSync(join(cwd, "SHA256SUMS"), "utf8"));
  const checked = payloads.filter((name) => name !== "SHA256SUMS");
  if (checksums.size !== checked.length || checked.some((name) => checksums.get(name) !== original[name][1])) {
    throw new Error("SHA256SUMS does not describe the original report assets");
  }
}

function verifyCutoffSignature(cwd: string, name: string): void {
  command(
    "cosign",
    [
      "verify-blob",
      "--bundle",
      `${name}${suffix}`,
      "--certificate-identity",
      signer,
      "--certificate-oidc-issuer",
      issuer,
      name,
    ],
    cwd,
  );
}

async function uploadCutoffSignature(cwd: string, name: string, token: string): Promise<void> {
  const asset = `${name}${suffix}`;
  const url = new URL(`https://uploads.github.com/repos/${cutoffRepo}/releases/${releaseId}/assets`);
  url.searchParams.set("name", asset);
  const body = readFileSync(join(cwd, asset), "utf8");
  const response = await fetch(url, {
    method: "POST",
    redirect: "error",
    signal: AbortSignal.timeout(30_000),
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "x-github-api-version": "2022-11-28",
    },
    body,
  });
  if (response.status !== 201) throw new Error(`GitHub did not append ${asset} (HTTP ${response.status})`);
  const saved = (await response.json()) as ReleaseAsset;
  if (saved.name !== asset || saved.digest !== `sha256:${createHash("sha256").update(body).digest("hex")}`) {
    throw new Error(`GitHub did not confirm the expected bytes for ${asset}`);
  }
}

async function signCutoff(mode: "check-cutoff" | "append-cutoff"): Promise<void> {
  const cwd = mkdtempSync(join(tmpdir(), "ebb-cutoff-signatures-"));
  try {
    const plan = cutoffPlan(cutoffRelease());
    download(cutoffRepo, legacyCutoffTag, cwd, [...payloads, ...plan.signed.map((name) => `${name}${suffix}`)]);
    verifyCutoffOriginals(cwd);
    for (const name of plan.signed) verifyCutoffSignature(cwd, name);
    console.log(`Verified ${payloads.length} original assets and ${plan.signed.length} existing signatures.`);
    if (mode === "check-cutoff" || !plan.pending.length) return;
    if (
      process.env.GITHUB_REPOSITORY !== cutoffRepo ||
      process.env.GITHUB_REF !== "refs/heads/main" ||
      process.env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
      process.env.GITHUB_WORKFLOW_REF !== `${cutoffRepo}/.github/workflows/sign-release-assets.yml@refs/heads/main` ||
      !process.env.GH_TOKEN
    ) {
      throw new Error("Appending is permitted only from the repository's exact manual main workflow");
    }
    for (const name of plan.pending) {
      command("cosign", ["sign-blob", "--yes", "--bundle", `${name}${suffix}`, name], cwd);
      verifyCutoffSignature(cwd, name);
    }
    for (const name of plan.pending) {
      if (!cutoffPlan(cutoffRelease()).pending.includes(name))
        throw new Error(`Release asset collision for ${name}${suffix}`);
      await uploadCutoffSignature(cwd, name, process.env.GH_TOKEN);
    }
    if (cutoffPlan(cutoffRelease()).pending.length)
      throw new Error("The cutoff release is still missing signature bundles");
    console.log(`Appended ${plan.pending.length} verified signature bundles.`);
  } finally {
    rmSync(cwd, { recursive: true, force: true });
  }
}

async function main(): Promise<void> {
  const [mode, repo, tag] = process.argv.slice(2);
  if (mode === "check-cutoff" || mode === "append-cutoff") {
    if (repo || tag) throw new Error("The legacy cutoff release is fixed");
    await signCutoff(mode);
    return;
  }
  if (
    (mode !== "verify" && mode !== "verify-provenance") ||
    !repo ||
    !safeRepository.test(repo) ||
    !tag ||
    ![dataTag, cutoffTag, scanTag, softwareTag, rustTag].some((pattern) => pattern.test(tag))
  ) {
    throw new Error(
      "Usage: release-signatures.ts {verify|verify-provenance} <owner/repo> <release tag> | check-cutoff | append-cutoff",
    );
  }
  const scratch = mkdtempSync(join(tmpdir(), "ebb-release-signatures-"));
  try {
    const listing = releaseAssets(repo, tag);
    verifyRelease(repo, tag, scratch, listing, mode === "verify-provenance");
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
