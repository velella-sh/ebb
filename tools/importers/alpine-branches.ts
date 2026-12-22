/**
 * Alpine support per branch, repository, architecture and package revision, written as offline
 * support-context claims in `registry/distro.json`.
 *
 *   node dist/tools/importers/alpine-branches.js            replay the recording and rewrite the outputs
 *   node dist/tools/importers/alpine-branches.js --record   read the public sources again first
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import { isIsoDate, type RegistryV2 } from "../../src/registry.js";
import type { SupportContextClaim } from "../../src/support-context.js";
import { versionScheme } from "../../src/vers.js";
import { metric } from "../metrics/header.js";
import { isoDate } from "./canonical.js";
import { distroPackageSources } from "./distro-packages.js";
import { scanCheckpoint } from "./kit/checkpoint.js";
import { liveBytes, liveContext } from "./kit/http.js";
import { readRecording, recordingContext, replayContext, writeRecording } from "./recording.js";
import { spliceSupportContext } from "./ubuntu-esm-depth.js";
import { ImporterError, type ImporterContext } from "./types.js";

export const SELECTION_PATH = "tools/importers/selection/alpine-branches.json";
export const RECORDING_PATH = "tests/importers/recordings/alpine-branches/recording.json";
export const BASELINE_PATH = "tests/importers/recordings/alpine-branches/baseline.json";
export const COVERAGE_PATH = "metrics/coverage/alpine-branches.json";
export const REGISTRY_PATH = "registry/distro.json";
const POLICY_URL = "https://alpinelinux.org/releases/";
const REQUEST_CAP = 40;
const INDEX_BYTE_CAP = 100_000_000;
const compare = versionScheme("apk").compare;

export interface AlpineSelection {
  schemaVersion: "ebb.alpine-branches.selection.v1";
  selectionQuery: string;
  cursor: { offset: number; limit: number; next: number | null };
  capturedAt: string;
  packages: string[];
  branches: string[];
  repositories: ("main" | "community")[];
  architectures: string[];
  skippedScopes: { scope: string; reason: string }[];
  inputs: { url: string; accessedAt: string; sha256: string; pointer: string }[];
  digest: string;
}

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

export function selectionDigest({ digest: _digest, ...core }: AlpineSelection) {
  return sha256(JSON.stringify(core));
}

export const indexUrl = (branch: string, repository: string, architecture: string) =>
  `https://dl-cdn.alpinelinux.org/alpine/${branch === "edge" ? "edge" : `v${branch}`}/${repository}/${architecture}/APKINDEX.tar.gz`;

/** Reads the `APKINDEX` member of the archive: a signature tar and an index tar, gzipped one after the other. */
export function indexText(archive: Uint8Array): string {
  const tar = gunzipSync(archive, { maxOutputLength: INDEX_BYTE_CAP });
  for (let offset = 0; offset + 512 <= tar.length; ) {
    const name = tar.toString("utf8", offset, offset + 100).replace(/\0.*$/su, "");
    const size = Number.parseInt(tar.toString("utf8", offset + 124, offset + 136), 8) || 0;
    const start = offset + 512;
    if (name === "APKINDEX") {
      if (start + size > tar.length) break;
      return tar.toString("utf8", start, start + size);
    }
    offset = start + Math.ceil(size / 512) * 512;
  }
  throw new ImporterError("The APK index archive is incomplete.");
}

const field = (stanza: string, key: string) =>
  stanza
    .split("\n")
    .find((line) => line.startsWith(`${key}:`))
    ?.slice(2);

/** The recorded form of an index: the digest of the whole archive and only the selected packages. */
export function indexExcerpt(archive: Uint8Array, packages: readonly string[]): string {
  const stanzas = indexText(archive)
    .split("\n\n")
    .filter((stanza) => packages.includes(field(stanza, "P") ?? ""))
    .map((stanza) =>
      stanza
        .split("\n")
        .filter((line) => /^[PVAo]:/u.test(line))
        .join("\n"),
    );
  return `${[`index-sha256:${sha256(archive)}`, ...stanzas].join("\n\n")}\n`;
}

/** `ImporterContext` reads text only, so a live run turns each binary index into its excerpt here. */
function indexContext(inner: ImporterContext, packages: readonly string[]): ImporterContext {
  return {
    now: inner.now,
    async fetchText(url, options) {
      if (!url.endsWith("/APKINDEX.tar.gz")) return inner.fetchText(url, options);
      return indexExcerpt(await liveBytes(url, 120_000), packages);
    },
  };
}

export interface AlpineWindow {
  branch: string;
  repository: "main" | "community";
  start: string;
  end: string;
}

/** Only a branch and repository with a published end date gets a window. Edge never does. */
export function repositoryWindows(body: string, selection: AlpineSelection): AlpineWindow[] {
  const feed = JSON.parse(body) as {
    release_branches?: {
      rel_branch?: string;
      branch_date?: unknown;
      eol_date?: unknown;
      repos?: { name?: string; eol_date?: unknown }[];
    }[];
  };
  if (!Array.isArray(feed.release_branches)) throw new ImporterError("Missing Alpine release branches.");
  return selection.branches
    .filter((branch) => branch !== "edge")
    .flatMap((branch) => {
      const entry = feed.release_branches!.find(({ rel_branch }) => rel_branch === `v${branch}`);
      if (!entry) throw new ImporterError(`Alpine releases do not list v${branch}.`);
      const start = entry.branch_date;
      return selection.repositories.flatMap((repository) => {
        const listed = entry.repos?.find(({ name }) => name === repository);
        // The branch date is the main repository's end; community carries its own.
        const end = repository === "main" && listed ? (listed.eol_date ?? entry.eol_date) : listed?.eol_date;
        return isIsoDate(start) && isIsoDate(end) ? [{ branch, repository, start, end }] : [];
      });
    });
}

export interface Membership {
  name: string;
  branch: string;
  repository: "main" | "community";
  architecture: string;
  version: string;
  url: string;
}

export async function observeMemberships(context: ImporterContext, selection: AlpineSelection): Promise<Membership[]> {
  const memberships: Membership[] = [];
  for (const branch of selection.branches)
    for (const repository of selection.repositories)
      for (const architecture of selection.architectures) {
        const url = indexUrl(branch, repository, architecture);
        const body = await context.fetchText(url);
        if (!body.startsWith("index-sha256:")) throw new ImporterError(`Unexpected index excerpt for ${url}.`);
        for (const stanza of body.trim().split("\n\n").slice(1)) {
          const name = field(stanza, "P");
          const version = field(stanza, "V");
          if (!name || !version) throw new ImporterError(`Incomplete package entry in ${url}.`);
          memberships.push({ name, branch, repository, architecture, version, url });
        }
      }
  return memberships;
}

export function claimsFor(membership: Membership, window: AlpineWindow, accessedAt: string): SupportContextClaim[] {
  const { name, branch, repository, architecture, version, url } = membership;
  const claim = (
    suffix: string,
    status: SupportContextClaim["status"],
    condition: string,
    dates: Pick<SupportContextClaim, "effectiveFrom" | "effectiveTo">,
  ): SupportContextClaim => ({
    id: `distro.alpine.${name}.${branch}-${repository}-${architecture}-${suffix}`,
    layer: "distribution",
    purl: `pkg:apk/alpine/${name}`,
    vers: `vers:apk/${version}`,
    status,
    scope: { distribution: "alpine", release: branch, repository, architecture },
    ...dates,
    conditions: [`${name} is in Alpine ${branch} ${repository} for ${architecture}. ${condition}`],
    sources: [
      { title: distroPackageSources.alpine.title, url: distroPackageSources.alpine.url, accessedAt },
      { title: "Alpine Linux release and repository support policy", url: POLICY_URL, accessedAt },
      { title: `Alpine ${branch} ${repository} ${architecture} package index`, url, accessedAt },
    ],
  });
  const dayBefore = new Date(Date.parse(window.end) - 86_400_000).toISOString().slice(0, 10);
  const supported = claim("supported", "supported", `The ${repository} repository is supported until ${window.end}.`, {
    effectiveFrom: window.start,
    effectiveTo: dayBefore,
  });
  // A closed window adds a second claim, so a query without a date reports the closed state.
  if (window.end > accessedAt) return [supported];
  return [
    supported,
    claim(
      "ended",
      repository === "main" ? "end-of-life" : "unsupported",
      `Support for the ${repository} repository ended on ${window.end}.`,
      { effectiveFrom: window.end },
    ),
  ];
}

export async function collect(context: ImporterContext, selection: AlpineSelection) {
  const today = isoDate(context.now);
  const windows = repositoryWindows(await context.fetchText(distroPackageSources.alpine.url), selection);
  const claims: SupportContextClaim[] = [];
  const facts: { key: string; version: string }[] = [];
  const unresolved: { key: string; reason: string }[] = [];
  for (const membership of await observeMemberships(context, selection)) {
    const { name, branch, repository, architecture, version } = membership;
    const key = `pkg:apk/alpine/${name}@${branch}/${repository}/${architecture}`;
    const window = windows.find((entry) => entry.branch === branch && entry.repository === repository);
    if (!window) {
      unresolved.push({ key, reason: `Alpine publishes no support end date for ${branch} ${repository}.` });
      continue;
    }
    claims.push(...claimsFor(membership, window, today));
    facts.push({ key, version });
  }
  return { claims, facts, unresolved };
}

const versions = (claim: SupportContextClaim) => claim.vers.slice("vers:apk/".length).split("|");

/** An index lists only the newest build, so earlier builds and memberships stay. */
export function mergeClaims(registry: RegistryV2, claims: readonly SupportContextClaim[]): RegistryV2 {
  const current = registry.supportContext?.claims ?? [];
  const isAlpine = (claim: SupportContextClaim) => claim.id.startsWith("distro.alpine.");
  const byId = new Map(current.filter(isAlpine).map((claim) => [claim.id, claim]));
  for (const claim of claims) {
    const prior = byId.get(claim.id);
    const list = [...new Set([...(prior ? versions(prior) : []), ...versions(claim)])].sort(compare);
    byId.set(claim.id, { ...claim, vers: `vers:apk/${list.join("|")}` });
  }
  const merged = current.filter((claim) => !isAlpine(claim));
  // The block keeps its place, so refreshes of other importers do not reorder each other's claims.
  const at = current.findIndex(isAlpine);
  merged.splice(at < 0 ? merged.length : at, 0, ...[...byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1)));
  return { ...registry, supportContext: { ...registry.supportContext, claims: merged } };
}

/** Claim content without access dates, so an unchanged refresh writes nothing. */
const content = (registry: RegistryV2) =>
  JSON.stringify(registry.supportContext?.claims, (key, value: unknown) => (key === "accessedAt" ? undefined : value));

export function coverageReport(
  selection: AlpineSelection,
  result: Awaited<ReturnType<typeof collect>>,
  baseline: { eligibleKeys: string[]; coveredKeys: string[] },
  replayIdentical: boolean,
) {
  const covered = new Set(result.facts.map(({ key }) => key));
  const numerator = baseline.eligibleKeys.filter((key) => covered.has(key)).length;
  return metric({
    date: selection.capturedAt,
    selection: { path: SELECTION_PATH, digest: selection.digest },
    coverage: {
      numerator,
      denominator: baseline.eligibleKeys.length,
      growth: numerator - baseline.coveredKeys.length,
    },
    uniqueVerifiedFacts: result.facts,
    claims: result.claims.length,
    unresolved: result.unresolved,
    freshness: { accessedAt: selection.capturedAt, maxAgeDays: 90 },
    // Each claim names the exact build listed in one index and the date published for that repository.
    precision: { basis: "recorded APKINDEX entries and releases.json dates", ambiguousPromoted: 0 },
    replay: { identicalOnRepeat: replayIdentical },
  });
}

async function main(args: string[]) {
  const { values } = parseArgs({ args, options: { record: { type: "boolean" } } });
  const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
  const selection = await json<AlpineSelection>(SELECTION_PATH);
  const registry = await json<RegistryV2>(REGISTRY_PATH);
  if (values.record) {
    const day = isoDate(new Date());
    const live = await scanCheckpoint(
      indexContext(liveContext(), selection.packages),
      ".cache/alpine-branches",
      day,
      REQUEST_CAP,
    );
    const recorder = recordingContext(live);
    const fresh = await collect(recorder.context, selection);
    if (content(mergeClaims(registry, fresh.claims)) === content(registry)) {
      console.log("Alpine branch support is unchanged.");
      return;
    }
    await writeRecording(RECORDING_PATH, recorder.recording("alpine-branches"));
    const recording = await readRecording(RECORDING_PATH);
    selection.capturedAt = recording.recordedAt;
    selection.inputs = recording.responses.map(({ url, body }) => ({
      url,
      accessedAt: recording.recordedAt,
      sha256: sha256(body!),
      pointer: url === distroPackageSources.alpine.url ? "/release_branches" : "P:",
    }));
    selection.digest = selectionDigest(selection);
    await writeFile(SELECTION_PATH, `${JSON.stringify(selection, null, 2)}\n`);
  }
  const recording = await readRecording(RECORDING_PATH);
  const first = await collect(replayContext(recording), selection);
  const second = await collect(replayContext(recording), selection);
  const text = await readFile(REGISTRY_PATH, "utf8");
  await writeFile(REGISTRY_PATH, spliceSupportContext(text, mergeClaims(JSON.parse(text) as RegistryV2, first.claims)));
  const report = coverageReport(
    selection,
    first,
    await json(BASELINE_PATH),
    JSON.stringify(first) === JSON.stringify(second),
  );
  await writeFile(COVERAGE_PATH, `${JSON.stringify(report, null, 2)}\n`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
