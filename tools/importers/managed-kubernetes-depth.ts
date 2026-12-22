/**
 * GKE release-channel, EKS support-stage and AKS support-plan windows, written as offline
 * support-context claims in the Kubernetes registry.
 *
 *   node dist/tools/importers/managed-kubernetes-depth.js            replay the recording and rewrite the outputs
 *   node dist/tools/importers/managed-kubernetes-depth.js --record   read the vendor pages again first
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import type { RegistryV2 } from "../../src/registry.js";
import type { SupportContextClaim } from "../../src/support-context.js";
import { writeRegistry } from "../build/registry-shards.js";
import { metric } from "../metrics/header.js";
import { isoDate } from "./canonical.js";
import { decodeEntities, stripHtml } from "./html.js";
import { liveContext } from "./kit/http.js";
import { exactScheduleDay, monthEnd, readCalendars, type Calendar } from "./managed-calendars.js";
import { readRecording, recordingContext, writeRecording, type Recording } from "./recording.js";
import { ImporterError } from "./types.js";

export const SELECTION_PATH = "tools/importers/selection/managed-kubernetes-depth.json";
export const RECORDING_PATH = "tests/importers/recordings/managed-kubernetes-depth/recording.json";
export const BASELINE_PATH = "tests/importers/recordings/managed-kubernetes-depth/baseline.json";
export const COVERAGE_PATH = "metrics/coverage/managed-kubernetes-depth.json";
export const REGISTRY_PATH = "registry/kubernetes.json";
const AKS_MONTH_POLICY =
  "Unless an explicit date is provided, the End of Life (EOL) date is the last day of the specified month.";
const GKE_CHANNELS = ["rapid", "regular", "stable", "extended"] as const;

export interface ManagedDepthSelection {
  schemaVersion: "ebb.managed-kubernetes-depth.selection.v1";
  selectionQuery: string;
  cursor: { offset: number; limit: number; next: number | null };
  capturedAt: string;
  skippedScopes: { scope: string; reason: string }[];
  inputs: { url: string; accessedAt: string; sha256: string; pointer: string }[];
  digest: string;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export function selectionDigest({ digest: _digest, ...core }: ManagedDepthSelection) {
  return sha256(JSON.stringify(core));
}

export async function kubernetesCalendars() {
  return (await readCalendars()).filter(({ registry }) => registry === "kubernetes");
}

// A local copy keeps `managed-calendars.ts`, which the evidence gates fingerprint, unchanged.
function tablesIn(html: string): string[][][] {
  return [...html.matchAll(/<table\b[^>]*>([^]*?)<\/table\s*>/giu)].map((table) =>
    table[1]!
      .split(/<tr\b[^>]*>/giu)
      .slice(1)
      .map((row) =>
        [...row.split(/<\/tr\s*>/iu, 1)[0]!.matchAll(/<t[hd]\b[^>]*>([^]*?)<\/t[hd]\s*>/giu)].map((cell) =>
          decodeEntities(stripHtml(cell[1]!.replace(/<sup\b[^>]*>[^]*?<\/sup\s*>/giu, "")))
            .replace(/\s+/gu, " ")
            .trim(),
        ),
      ),
  );
}

/** Keeps only the calendar tables (and Azure's month-end policy), so recordings stay small. */
export function compactPage(calendar: Calendar, html: string): string {
  const headers = calendar.tables.map((table) => table.headers.join("\u0000"));
  const tables = [...html.matchAll(/<table\b[^>]*>[^]*?<\/table\s*>/giu)]
    .map(([table]) => table)
    .filter((table) => headers.includes(tablesIn(table)[0]?.[0]?.join("\u0000") ?? ""));
  const policy = html.replace(/<[^>]+>/gu, "").replace(/\s+/gu, " ");
  return [...tables, ...(policy.includes(AKS_MONTH_POLICY) ? [`<p>${AKS_MONTH_POLICY}</p>`] : [])].join("\n");
}

interface Day {
  /** The exact day, only when the vendor states one as final. */
  date?: string;
  text: string;
}

function day(cell: string | undefined): Day {
  const text = cell ?? "";
  const date = exactScheduleDay(text);
  return date ? { date, text: date } : { text };
}

export interface Unresolved {
  key: string;
  reason: string;
}

/** Claims of one vendor page. Throws on a missing table, so a partial response promotes nothing. */
export function claimsFor(calendar: Calendar, html: string, accessedAt: string) {
  const claims: SupportContextClaim[] = [];
  const keys: string[] = [];
  const unresolved: Unresolved[] = [];
  // Vendors italicise dates that are still estimates.
  const marked = html.replace(/<(i|em)>([^<]*\d{4}[^<]*)<\/\1>/giu, "$2 (estimated)");
  const tables = tablesIn(marked);
  const monthEnds = html.includes(AKS_MONTH_POLICY);
  const name = calendar.purl.replace("pkg:generic/", "");
  const rows = new Map<string, string[][]>();
  for (const table of calendar.tables) {
    const found = tablesIn(html).findIndex((rowsOfTable) => rowsOfTable[0]?.join("|") === table.headers.join("|"));
    const body = tables[found]?.slice(table.headerRows ?? 1).filter((cells) => /^\d+\.\d+$/u.test(cells[0] ?? ""));
    if (found < 0 || !body?.length)
      throw new ImporterError(`${calendar.product}: expected calendar table is missing at ${table.url}`);
    for (const cells of body) {
      if (cells.length !== (table.columns ?? table.headers.length))
        throw new ImporterError(`${calendar.product} ${cells[0]}: unexpected column count at ${table.url}`);
      rows.set(cells[0]!, [...(rows.get(cells[0]!) ?? []), cells]);
    }
  }
  const url = calendar.tables[0]!.url;
  for (const [minor, variants] of rows) {
    const [major, next] = minor.split(".").map(Number) as [number, number];
    const add = (
      scope: "standard" | "extended" | "lts" | (typeof GKE_CHANNELS)[number] | "all",
      end: Day | undefined,
      condition: string,
      extra: { scope?: SupportContextClaim["scope"]; from?: string | undefined } = {},
    ) => {
      const key = `${calendar.purl}@${minor}#${scope}`;
      if (scope !== "all") keys.push(key);
      const to = end?.date ?? (monthEnds ? monthEnd(end?.text) : undefined);
      if (!to) {
        if (scope !== "all") unresolved.push({ key, reason: `No final end date: "${end?.text || "(empty)"}".` });
        return;
      }
      claims.push({
        id: `kubernetes.managed-context.${name}.${minor}.${scope}`,
        layer: "managed-service",
        purl: calendar.purl,
        vers: `vers:semver/>=${major}.${next}.0|<${major}.${next + 1}.0`,
        status: "supported",
        ...(extra.scope && { scope: extra.scope }),
        ...(extra.from && extra.from <= to && { effectiveFrom: extra.from }),
        effectiveTo: to,
        conditions: [condition],
        sources: [{ title: `${calendar.product} calendar, ${minor}`, url, accessedAt }],
      });
    };
    // The same minor can appear in two tables; a disagreement on the end date is not resolved here.
    const agreed = (column: number) => {
      const values = [...new Set(variants.map((cells) => cells[column]).filter(Boolean))];
      return values.length === 1 ? day(values[0]) : undefined;
    };

    if (calendar.vendor === "google") {
      const cells = variants[0]!;
      const channels = GKE_CHANNELS.map((channel, i) => ({
        channel,
        available: day(cells[1 + i * 2]),
        upgrade: day(cells[2 + i * 2]),
      }));
      const standard = day(cells[9]);
      const extended = day(cells[10]);
      const summary = channels.map(({ channel, upgrade }) => `${channel} ${upgrade.text || "not published"}`);
      add(
        "all",
        standard,
        `GKE ${minor} standard support ends ${standard.text}. Dates differ by release channel; supply context.stream (rapid, regular, stable or extended). Auto-upgrade: ${summary.join(", ")}.`,
        { from: channels[0]!.available.date },
      );
      for (const { channel, available, upgrade } of channels) {
        const end = channel === "extended" ? extended : standard;
        add(
          channel,
          end,
          `GKE ${minor} on the ${channel} channel: available ${available.text || "not published"}, auto-upgrade ${upgrade.text || "not published"}, ${channel === "extended" ? "extended" : "standard"} support ends ${end.text}. Channel dates do not say when a particular cluster upgrades.`,
          { scope: { stream: channel }, from: available.date },
        );
      }
    } else if (calendar.vendor === "aws") {
      const released = day(variants[0]![2]);
      const standard = agreed(3);
      const extended = agreed(4);
      add("standard", standard, `Amazon EKS ${minor} standard support ends ${standard?.text}.`, {
        from: released.date,
      });
      add(
        "extended",
        extended,
        `Amazon EKS ${minor} extended support ends ${extended?.text}. It applies to clusters whose upgrade policy allows extended support.`,
        { scope: { plan: "extended" }, from: released.date },
      );
    } else {
      const community = agreed(4);
      const lts = day(variants.find((cells) => cells[5] && !cells[5].startsWith("Until"))?.[5]);
      add(
        "standard",
        community,
        `AKS ${minor} community support ends ${community?.text} (month precision unless a day is given).`,
      );
      add(
        "lts",
        lts.text ? lts : undefined,
        `AKS ${minor} long-term support ends ${lts.text} (month precision unless a day is given). It applies only to clusters that opt in to the LTS plan.`,
        { scope: { plan: "lts" } },
      );
    }
  }
  return { claims, keys, unresolved };
}

export async function collect(recording: Recording, selection: ManagedDepthSelection) {
  const claims: SupportContextClaim[] = [];
  const keys: string[] = [];
  const unresolved: Unresolved[] = [];
  for (const calendar of await kubernetesCalendars()) {
    const url = calendar.tables[0]!.url;
    const body = recording.responses.find((response) => response.url === url)?.body;
    const input = selection.inputs.find((entry) => entry.url === url);
    if (body === undefined || !input) throw new ImporterError(`The recording has no response for ${url}.`);
    const result = claimsFor(calendar, body, input.accessedAt);
    claims.push(...result.claims);
    keys.push(...result.keys);
    unresolved.push(...result.unresolved);
  }
  return { claims, keys, unresolved };
}

/**
 * Replaces each revised claim and keeps its earlier schedule in `conditions`. Claims a vendor page no
 * longer lists stay, and a claim with an unchanged window keeps its recorded access date.
 */
export function mergeClaims(
  registry: RegistryV2,
  claims: readonly SupportContextClaim[],
  revisedAt: string,
): RegistryV2 {
  const merged = new Map((registry.supportContext?.claims ?? []).map((claim) => [claim.id, claim]));
  for (const claim of claims) {
    const prior = merged.get(claim.id);
    const [before, ...history] = prior?.conditions ?? [];
    if (!prior) merged.set(claim.id, claim);
    else if (before !== claim.conditions![0] || prior.effectiveTo !== claim.effectiveTo)
      merged.set(claim.id, {
        ...claim,
        conditions: [...claim.conditions!, ...history, `Revised ${revisedAt}. Previously: ${before}`],
      });
  }
  if (!merged.size) return registry;
  return { ...registry, supportContext: { ...registry.supportContext, claims: [...merged.values()] } };
}

export function coverageReport(
  selection: ManagedDepthSelection,
  result: Awaited<ReturnType<typeof collect>>,
  registry: RegistryV2,
  baseline: { eligibleKeys: string[]; coveredKeys: string[] },
  replayIdentical: boolean,
) {
  const claims = new Map((registry.supportContext?.claims ?? []).map((claim) => [claim.id, claim]));
  const facts = baseline.eligibleKeys.flatMap((key) => {
    const [purl, rest] = key.split("@") as [string, string];
    const [minor, scope] = rest.split("#");
    const claim = claims.get(`kubernetes.managed-context.${purl.replace("pkg:generic/", "")}.${minor}.${scope}`);
    return claim ? [{ key, supportedTo: claim.effectiveTo }] : [];
  });
  const covered = new Set(facts.map(({ key }) => key));
  const unresolved = [
    ...baseline.eligibleKeys
      .filter((key) => !covered.has(key))
      .map((key) => result.unresolved.find((item) => item.key === key) ?? { key, reason: "Not on the recorded page." }),
    ...result.keys
      .filter((key) => !baseline.eligibleKeys.includes(key))
      .map((key) => ({ key, reason: "Outside the frozen cohort; counted only as inventory." })),
  ];
  return metric({
    date: selection.capturedAt,
    selection: { path: SELECTION_PATH, digest: selection.digest },
    coverage: {
      numerator: covered.size,
      denominator: baseline.eligibleKeys.length,
      growth: covered.size - baseline.coveredKeys.length,
    },
    uniqueVerifiedFacts: facts,
    unresolved,
    freshness: {
      accessedAt: selection.inputs.map(({ url, accessedAt }) => ({ url, accessedAt })),
      maxAgeDays: 90,
    },
    precision: { basis: "recorded vendor table cells", ambiguousPromoted: 0 },
    replay: { identicalOnRepeat: replayIdentical },
  });
}

/** A page that cannot be read completely keeps its previous response and access date. */
async function record(selection: ManagedDepthSelection, previous: Recording) {
  const now = new Date();
  const live = liveContext(now);
  const recorder = recordingContext({
    now,
    async fetchText(url, options) {
      const calendar = (await kubernetesCalendars()).find((item) => item.tables[0]!.url === url)!;
      const body = compactPage(calendar, await live.fetchText(url, options));
      claimsFor(calendar, body, isoDate(now));
      return body;
    },
  });
  const inputs: ManagedDepthSelection["inputs"] = [];
  const bodies: Recording["responses"] = [];
  for (const calendar of await kubernetesCalendars()) {
    const url = calendar.tables[0]!.url;
    try {
      const body = await recorder.context.fetchText(url, { accept: "text/html" });
      bodies.push(recorder.recording("").responses.find((response) => response.url === url)!);
      inputs.push({ url, accessedAt: isoDate(now), sha256: sha256(body), pointer: "/table" });
    } catch (error) {
      console.error(`${url}: keeping the previous response. ${(error as Error).message}`);
      bodies.push(previous.responses.find((response) => response.url === url)!);
      inputs.push(selection.inputs.find((input) => input.url === url)!);
    }
  }
  const recording = { ...recorder.recording("managed-kubernetes-depth"), responses: bodies };
  return { recording, inputs };
}

async function main(args: string[]) {
  const { values } = parseArgs({ args, options: { record: { type: "boolean" } } });
  const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
  const selection = await json<ManagedDepthSelection>(SELECTION_PATH);
  const text = await readFile(REGISTRY_PATH, "utf8");
  const registry = JSON.parse(text) as RegistryV2;
  let recording = await readRecording(RECORDING_PATH);
  if (values.record) {
    const fresh = await record(selection, recording);
    const next = { ...selection, inputs: fresh.inputs, capturedAt: fresh.recording.recordedAt };
    const { claims } = await collect(fresh.recording, next);
    if (isDeepStrictEqual(mergeClaims(registry, claims, next.capturedAt), registry)) {
      console.log("Managed Kubernetes windows are unchanged.");
      return;
    }
    await writeRecording(RECORDING_PATH, fresh.recording);
    next.digest = selectionDigest(next);
    Object.assign(selection, next);
    await writeFile(SELECTION_PATH, `${JSON.stringify(selection, null, 2)}\n`);
    recording = await readRecording(RECORDING_PATH);
  }
  const first = await collect(recording, selection);
  const second = await collect(recording, selection);
  const merged = mergeClaims(registry, first.claims, selection.capturedAt);
  if (!isDeepStrictEqual(merged, registry)) writeRegistry(REGISTRY_PATH, `${JSON.stringify(merged, null, 2)}\n`);
  const report = coverageReport(
    selection,
    first,
    merged,
    await json(BASELINE_PATH),
    isDeepStrictEqual(first, second) && isDeepStrictEqual(mergeClaims(merged, second.claims, "replay"), merged),
  );
  await writeFile(COVERAGE_PATH, `${JSON.stringify(report, null, 2)}\n`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
