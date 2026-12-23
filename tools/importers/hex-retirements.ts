/**
 * Hex release retirements for a fixed package cohort, written as offline upstream support-context claims in
 * `registry/elixir.json`. A reinstated release keeps its claim and gains `withdrawnOn`.
 *
 *   node dist/tools/importers/hex-retirements.js            replay the recording and rewrite the outputs
 *   node dist/tools/importers/hex-retirements.js --record   read the public repository again first
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { gunzipSync } from "node:zlib";
import type { RegistryV2 } from "../../src/registry.js";
import type { SupportContextClaim } from "../../src/support-context.js";
import { metric } from "../metrics/header.js";
import { isoDate } from "./canonical.js";
import { scanCheckpoint } from "./kit/checkpoint.js";
import { liveBytes, liveContext } from "./kit/http.js";
import { readRecording, recordingContext, replayContext, writeRecording } from "./recording.js";
import { ImporterError, type ImporterContext } from "./types.js";

export const SELECTION_PATH = "tools/importers/selection/hex-retirements.json";
export const RECORDING_PATH = "tests/importers/recordings/hex-retirements/recording.json";
export const BASELINE_PATH = "tests/importers/recordings/hex-retirements/baseline.json";
export const COVERAGE_PATH = "metrics/coverage/hex-retirements.json";
export const REGISTRY_PATH = "registry/elixir.json";
const POLICY_URL = "https://hexdocs.pm/hex/Mix.Tasks.Hex.Retire.html";
const REQUEST_CAP = 40;
const BYTE_CAP = 20_000_000;
/** `RetirementReason` in the Hex registry protobuf. A code this list lacks stays a number. */
const REASONS = ["other", "invalid", "security", "deprecated", "renamed"];

export interface HexSelection {
  schemaVersion: "ebb.hex-retirements.selection.v1";
  selectionQuery: string;
  cursor: { offset: number; limit: number; next: number | null };
  capturedAt: string;
  repository: "hexpm";
  packages: string[];
  skippedScopes: { scope: string; reason: string }[];
  inputs: { url: string; accessedAt: string; sha256: string; pointer: string }[];
  digest: string;
}

export interface HexRelease {
  version: string;
  retired?: { reason: string; message?: string };
}

const sha256 = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

export function selectionDigest({ digest: _digest, ...core }: HexSelection) {
  return sha256(JSON.stringify(core));
}

export const packageUrl = (name: string) => `https://repo.hex.pm/packages/${name}`;

/** The protobuf fields of one message. The registry uses only varints and length-delimited values. */
function fields(bytes: Uint8Array): [number, number | Uint8Array][] {
  let at = 0;
  const varint = () => {
    for (let value = 0, scale = 1; at < bytes.length; scale *= 128) {
      const byte = bytes[at++]!;
      value += (byte & 127) * scale;
      if (byte < 128) return value;
    }
    throw new ImporterError("The Hex registry response is truncated.");
  };
  const out: [number, number | Uint8Array][] = [];
  while (at < bytes.length) {
    const key = varint();
    if (key % 8 === 0) out.push([Math.floor(key / 8), varint()]);
    else if (key % 8 === 2) {
      const end = varint() + at;
      if (end > bytes.length) throw new ImporterError("The Hex registry response is truncated.");
      out.push([Math.floor(key / 8), bytes.subarray(at, end)]);
      at = end;
    } else throw new ImporterError("The Hex registry response has an unknown wire type.");
  }
  return out;
}

const all = (message: Uint8Array, field: number) =>
  fields(message)
    .filter(([number]) => number === field)
    .map(([, value]) => value);
const bytesOf = (message: Uint8Array, field: number) => all(message, field)[0] as Uint8Array | undefined;
const textOf = (message: Uint8Array, field: number) => {
  const value = bytesOf(message, field);
  return value && Buffer.from(value).toString("utf8");
};

/** The recorded form of `/packages/<name>`: the archive digest, identity and each release's retirement. */
export function packageExcerpt(archive: Uint8Array): string {
  const payload = bytesOf(gunzipSync(archive, { maxOutputLength: BYTE_CAP }), 1);
  if (!payload) throw new ImporterError("The Hex registry response has no payload.");
  const releases = (all(payload, 1) as Uint8Array[]).map((release) => {
    const status = bytesOf(release, 4);
    const code = status && Number(all(status, 1)[0] ?? 0);
    const message = status && textOf(status, 2);
    return {
      version: textOf(release, 1),
      ...(code === undefined
        ? {}
        : { retired: { reason: REASONS[code] ?? String(code), ...(message ? { message } : {}) } }),
    };
  });
  return `${JSON.stringify({ sha256: sha256(archive), name: textOf(payload, 2), repository: textOf(payload, 3), releases }, null, 1)}\n`;
}

/** A response for another repository or package, or with no releases, is partial and stops the run. */
export async function observe(context: ImporterContext, selection: HexSelection) {
  const observed: { name: string; releases: HexRelease[] }[] = [];
  for (const name of selection.packages) {
    const url = packageUrl(name);
    const body = JSON.parse(await context.fetchText(url)) as {
      name?: string;
      repository?: string;
      releases?: HexRelease[];
    };
    if (body.repository !== selection.repository || body.name !== name)
      throw new ImporterError(`${url} does not identify ${selection.repository}/${name}.`);
    const releases = body.releases ?? [];
    const versions = new Set(releases.map(({ version }) => version));
    if (!releases.length || versions.has(undefined as never) || versions.size !== releases.length)
      throw new ImporterError(`${url} has missing or duplicate releases.`);
    observed.push({ name, releases });
  }
  return observed;
}

function claimFor(name: string, { version, retired }: Required<HexRelease>, day: string): SupportContextClaim {
  const url = packageUrl(name);
  return {
    id: `elixir.hex.${name}.${version}.retired-${day}`,
    layer: "upstream",
    purl: `pkg:hex/${name}`,
    vers: `vers:semver/${version}`,
    status: "unsupported",
    effectiveFrom: day,
    conditions: [
      `${name} ${version} is retired on Hex. Reason code: ${retired.reason}.`,
      ...(retired.message ? [`Publisher message, unverified guidance: ${retired.message}`] : []),
    ],
    sources: [
      { title: `Hex registry releases of ${name}`, url, accessedAt: day },
      { title: "Hex release retirement", url: POLICY_URL, accessedAt: day },
    ],
  };
}

const isHex = (claim: SupportContextClaim) => claim.id.startsWith("elixir.hex.");

/**
 * Compare one complete observation with the recorded claims. A claim is never removed: a release that is no
 * longer retired, or is retired for another reason, closes it. A release the response omits is left alone.
 */
export function reconcile(
  claims: readonly SupportContextClaim[],
  observed: Awaited<ReturnType<typeof observe>>,
  day: string,
): SupportContextClaim[] {
  const byId = new Map(claims.filter(isHex).map((claim) => [claim.id, claim]));
  for (const { name, releases } of observed)
    for (const release of releases) {
      const open = [...byId.values()].find(
        (claim) =>
          claim.purl === `pkg:hex/${name}` && claim.vers === `vers:semver/${release.version}` && !claim.withdrawnOn,
      );
      const next = release.retired && claimFor(name, release as Required<HexRelease>, day);
      if (open && next && open.conditions!.join("\n") === next.conditions!.join("\n")) continue;
      if (open) byId.set(open.id, { ...open, withdrawnOn: day });
      if (next) byId.set(next.id, next);
    }
  const others = claims.filter((claim) => !isHex(claim));
  return [...others, ...[...byId.values()].sort((a, b) => (a.id < b.id ? -1 : 1))];
}

export async function collect(context: ImporterContext, selection: HexSelection) {
  const observed = await observe(context, selection);
  const facts = observed.flatMap(({ name, releases }) =>
    releases.flatMap(({ version, retired }) =>
      retired ? [{ key: `pkg:hex/${name}@${version}`, reason: retired.reason }] : [],
    ),
  );
  return { day: isoDate(context.now), observed, facts };
}

/** `supportContext` is the last registry member, so the rules above it keep their bytes. */
export function spliceClaims(text: string, claims: readonly SupportContextClaim[]) {
  const start = text.indexOf(',\n  "supportContext": ');
  const head = start < 0 ? text.trimEnd().slice(0, -1).trimEnd() : text.slice(0, start);
  const block = JSON.stringify({ claims }, null, 2).replaceAll("\n", "\n  ");
  return `${head},\n  "supportContext": ${block}\n}\n`;
}

export function coverageReport(
  selection: HexSelection,
  result: Awaited<ReturnType<typeof collect>>,
  baseline: { eligibleKeys: string[]; coveredKeys: string[] },
  claims: readonly SupportContextClaim[],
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
    claims: claims.filter(isHex).length,
    withdrawn: claims.filter((claim) => isHex(claim) && claim.withdrawnOn).length,
    unresolved: baseline.eligibleKeys
      .filter((key) => !covered.has(key))
      .map((key) => ({ key, reason: "The latest complete observation does not list this release as retired." })),
    evidence: selection.inputs.map(({ url, sha256 }) => ({ url, sha256 })),
    freshness: { accessedAt: selection.capturedAt, maxAgeDays: 90 },
    precision: { basis: "retirement status in the recorded Hex registry responses", ambiguousPromoted: 0 },
    replay: { identicalOnRepeat: replayIdentical },
  });
}

async function main(args: string[]) {
  const { values } = parseArgs({ args, options: { record: { type: "boolean" } } });
  const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
  const selection = await json<HexSelection>(SELECTION_PATH);
  const text = await readFile(REGISTRY_PATH, "utf8");
  const current = (JSON.parse(text) as RegistryV2).supportContext?.claims ?? [];
  if (values.record) {
    const live = await scanCheckpoint(
      {
        now: new Date(),
        async fetchText(url) {
          return packageExcerpt(await liveBytes(url, 30_000));
        },
      },
      ".cache/hex-retirements",
      isoDate(liveContext().now),
      REQUEST_CAP,
    );
    const recorder = recordingContext(live);
    const fresh = await collect(recorder.context, selection);
    // Unchanged retirements write nothing, so a new release alone opens no pull request.
    if (current.length && JSON.stringify(reconcile(current, fresh.observed, fresh.day)) === JSON.stringify(current)) {
      console.log("Hex retirements are unchanged.");
      return;
    }
    await writeRecording(RECORDING_PATH, recorder.recording("hex-retirements"));
    const recording = await readRecording(RECORDING_PATH);
    selection.capturedAt = recording.recordedAt;
    selection.inputs = recording.responses.map(({ url, body }) => ({
      url,
      accessedAt: recording.recordedAt,
      sha256: sha256(body!),
      pointer: "/releases",
    }));
    selection.digest = selectionDigest(selection);
    await writeFile(SELECTION_PATH, `${JSON.stringify(selection, null, 2)}\n`);
  }
  const recording = await readRecording(RECORDING_PATH);
  const first = await collect(replayContext(recording), selection);
  const second = await collect(replayContext(recording), selection);
  const claims = reconcile(current, first.observed, first.day);
  await writeFile(REGISTRY_PATH, spliceClaims(text, claims));
  const report = coverageReport(
    selection,
    first,
    await json(BASELINE_PATH),
    claims,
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
