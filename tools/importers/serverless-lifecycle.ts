/**
 * Google Cloud Run functions and Azure Functions lifecycle stages, written as `managed-service`
 * support context claims in `registry/serverless.json`. Google is scoped by function generation
 * (`plan`), .NET on Azure by worker model (`stream`).
 *
 *   node dist/tools/importers/serverless-lifecycle.js            replay the recording and rewrite the outputs
 *   node dist/tools/importers/serverless-lifecycle.js --record   read the vendor pages again first
 */
import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { isDeepStrictEqual, parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import type { RegistryV2 } from "../../src/registry.js";
import type { SupportContextClaim, SupportContextScope } from "../../src/support-context.js";
import { writeRegistry } from "../build/registry-shards.js";
import { metric } from "../metrics/header.js";
import { isoDate } from "./canonical.js";
import { decodeEntities, stripHtml } from "./html.js";
import { scanCheckpoint } from "./kit/checkpoint.js";
import { liveContext } from "./kit/http.js";
import { readRecording, recordingContext, replayContext, writeRecording } from "./recording.js";
import { GCLOUD_RUNTIME_SUPPORT_URL, parseGCloudRuntimePage } from "./serverless-2.js";
import { ImporterError, type ImporterContext } from "./types.js";

export const SELECTION_PATH = "tools/importers/selection/serverless-lifecycle.json";
export const RECORDING_PATH = "tests/importers/recordings/serverless-lifecycle/recording.json";
export const BASELINE_PATH = "tests/importers/recordings/serverless-lifecycle/baseline.json";
export const COVERAGE_PATH = "metrics/coverage/serverless-lifecycle.json";
export const REGISTRY_PATH = "registry/serverless.json";
export const GOOGLE_FETCH_URL = `${GCLOUD_RUNTIME_SUPPORT_URL}?hl=en`;
export const AZURE_URL = "https://learn.microsoft.com/en-us/azure/azure-functions/supported-languages";
const REQUEST_CAP = 10;

export interface ServerlessSelection {
  schemaVersion: "ebb.serverless-lifecycle.selection.v1";
  selectionQuery: string;
  cursor: { offset: number; limit: number; next: number | null };
  capturedAt: string;
  skippedScopes: { scope: string; reason: string }[];
  inputs: { url: string; accessedAt: string; sha256: string; pointer: string; archiveUrl?: string }[];
  digest: string;
}

const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");

export function selectionDigest({ digest: _digest, ...core }: ServerlessSelection) {
  return sha256(JSON.stringify(core));
}

/** One subject in one deployment model, with only the dates its vendor states to the day. */
export interface Stage {
  key: string;
  id: string;
  purl: string;
  vers: string;
  scope: SupportContextScope;
  source: { title: string; url: string };
  /** First day new work is no longer supported. */
  deprecated?: string;
  /** First day the vendor no longer deploys the runtime. */
  decommissioned?: string;
  conditions: { supported: string; unsupported: string; "end-of-life": string };
}

type Unresolved = { key: string; reason: string };

const GOOGLE_PLANS: Record<string, string> = { "1st gen": "1st-gen", "Run functions": "run-functions" };
const GOOGLE_FAMILIES = ["nodejs", "python", "go", "java", "ruby", "php", "dotnet"];

export function googleStages(html: string): { stages: Stage[]; unresolved: Unresolved[] } {
  const rows = parseGCloudRuntimePage(html);
  // A truncated or redesigned page must never replace the recorded snapshot.
  const missing = GOOGLE_FAMILIES.filter((family) => !rows.some(({ identifier }) => identifier.startsWith(family)));
  if (missing.length) throw new ImporterError(`The Google runtime page has no ${missing.join(", ")} schedule.`);
  const stages: Stage[] = [];
  const unresolved: Unresolved[] = [];
  for (const row of rows) {
    for (const generation of row.generations) {
      const plan = GOOGLE_PLANS[generation];
      const key = `google:${row.identifier}:${plan ?? generation}`;
      if (!plan) {
        unresolved.push({ key, reason: `Unknown generation "${generation}".` });
        continue;
      }
      // Only an exact day is a phase boundary; a month or an empty cell stays unresolved.
      const decommissioned = row.decommissionText === row.decommission ? row.decommission : undefined;
      for (const [phase, date, text] of [
        ["deprecation", row.deprecation, row.deprecationText],
        ["decommission", decommissioned, row.decommissionText],
      ] as const)
        if (!date) unresolved.push({ key, reason: `${phase} cell is "${text || "(empty)"}".` });
      if (!row.deprecation && !decommissioned) continue;
      stages.push({
        key,
        id: `serverless.google-cloud-functions.${row.identifier}.${plan}`,
        purl: `pkg:generic/google-cloud-functions-runtime/${row.identifier}`,
        vers: "vers:semver/*",
        scope: { provider: "google-cloud-functions", plan },
        source: { title: "Cloud Run functions runtime support", url: GCLOUD_RUNTIME_SUPPORT_URL },
        ...(row.deprecation && { deprecated: row.deprecation }),
        ...(decommissioned && { decommissioned }),
        conditions: {
          supported: `${row.name} on ${generation} is before its deprecation date.`,
          unsupported: `Deprecated: ${row.name} on ${generation} gets no runtime support, though Google still allows creation and redeployment.`,
          "end-of-life": `Decommissioned: ${row.name} on ${generation} cannot be created or redeployed, and running workloads may be disabled.`,
        },
      });
    }
  }
  return { stages, unresolved };
}

const AZURE_LANGUAGES: Record<string, string> = {
  csharp: "dotnet",
  java: "java",
  javascript: "node",
  powershell: "powershell",
  python: "python",
  go: "go",
};

const text = (html: string) => decodeEntities(stripHtml(html)).replace(/\s+/g, " ").trim();

function englishDay(value: string): string | undefined {
  if (!/^[A-Z][a-z]+ \d{1,2}, \d{4}$/.test(value)) return undefined;
  const time = Date.parse(`${value} UTC`);
  return Number.isNaN(time) ? undefined : isoDate(new Date(time));
}

/** `8` covers every 8.x release, `3.13` every 3.13.x release. */
function releaseRange(version: string) {
  const parts = version.split(".").map(Number);
  const upper = [...parts.slice(0, -1), parts.at(-1)! + 1];
  const full = (list: number[]) => [...list, 0, 0].slice(0, 3).join(".");
  return `vers:semver/>=${full(parts)}|<${full(upper)}`;
}

export function azureStages(html: string): { stages: Stage[]; unresolved: Unresolved[] } {
  const section = html.split('id="languages-by-runtime-version"')[1]?.split('id="managed-linux-images')[0] ?? "";
  const tables = new Map(
    section.split('data-pivot="programming-language-').flatMap((chunk) => {
      const language = AZURE_LANGUAGES[/^[a-z]+/.exec(chunk)?.[0] ?? ""];
      const table = /<table\b[\s\S]*?<\/table>/i.exec(chunk)?.[0];
      return language && table ? [[language, table] as const] : [];
    }),
  );
  const inProcess = englishDay(
    /Support for the in-process model ended on ([A-Z][a-z]+ \d{1,2}, \d{4})/.exec(text(section))?.[1] ?? "",
  );
  if (tables.size !== Object.keys(AZURE_LANGUAGES).length || !inProcess)
    throw new ImporterError("The Azure Functions page has no complete language support section.");
  const source = { title: "Supported languages in Azure Functions", url: AZURE_URL };
  const stages: Stage[] = [
    {
      key: "azure:dotnet:in-process",
      id: "serverless.azure-functions.dotnet.in-process",
      purl: "pkg:generic/azure-functions-dotnet",
      vers: "vers:semver/*",
      scope: { provider: "azure-functions", stream: "in-process" },
      source,
      deprecated: inProcess,
      conditions: {
        supported: "The .NET in-process model is before its end of support.",
        unsupported: "Support for the .NET in-process model has ended. Migrate to the isolated worker model.",
        "end-of-life": "",
      },
    },
  ];
  const unresolved: Unresolved[] = [];
  for (const [language, table] of tables) {
    const rows = [...table.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/gi)]
      .map((row) => [...row[1]!.matchAll(/<td\b[^>]*>([\s\S]*?)<\/td>/gi)].map((cell) => text(cell[1]!)))
      .filter((cells) => cells.length >= 3);
    for (const [name, level, end] of rows as [string, string, string][]) {
      const version = /^(?:\.NET|Java|Node\.js|PowerShell|Python|Go) (\d+(?:\.\d+)?)$/.exec(name)?.[1];
      const model = language === "dotnet" ? "isolated" : undefined;
      const key = `azure:${language}${version ?? `:${name}`}${model ? `:${model}` : ""}`;
      const day = englishDay(end);
      if (!version || !level.startsWith("GA") || !day) {
        unresolved.push({ key, reason: `"${name}" is listed as ${level} until "${end}".` });
        continue;
      }
      stages.push({
        key,
        id: `serverless.azure-functions.${language}${version}${model ? `.${model}` : ""}`,
        purl: `pkg:generic/azure-functions-${language}`,
        vers: releaseRange(version),
        scope: { provider: "azure-functions", ...(model && { stream: model }) },
        source,
        deprecated: day,
        conditions: {
          supported: `${name}${model ? " (isolated worker model)" : ""} is listed as ${level}.`,
          unsupported: `${name}${model ? " (isolated worker model)" : ""} has reached its end-of-support date.`,
          "end-of-life": "",
        },
      });
    }
  }
  return { stages, unresolved };
}

export async function collect(context: ImporterContext) {
  const google = googleStages(await context.fetchText(GOOGLE_FETCH_URL, { accept: "text/html" }));
  const azure = azureStages(await context.fetchText(AZURE_URL, { accept: "text/html" }));
  return {
    accessedAt: isoDate(context.now),
    stages: [...google.stages, ...azure.stages],
    unresolved: [...google.unresolved, ...azure.unresolved],
  };
}

const dayBefore = (day: string) => isoDate(new Date(Date.parse(`${day}T00:00:00Z`) - 86_400_000));

export function claimsFor(stage: Stage, accessedAt: string): SupportContextClaim[] {
  const { id, purl, vers, scope, source, deprecated, decommissioned } = stage;
  const claim = (
    suffix: string,
    status: SupportContextClaim["status"],
    dates: Pick<SupportContextClaim, "effectiveFrom" | "effectiveTo">,
  ): SupportContextClaim => ({
    id: `${id}.${suffix}`,
    layer: "managed-service",
    purl,
    vers,
    status,
    scope,
    ...dates,
    conditions: [stage.conditions[status]],
    sources: [{ ...source, accessedAt }],
  });
  return [
    // Without a deprecation day there is no evidence for when support was still offered.
    ...(deprecated ? [claim("supported", "supported", { effectiveTo: dayBefore(deprecated) })] : []),
    ...(deprecated ? [claim("deprecated", "unsupported", { effectiveFrom: deprecated })] : []),
    ...(decommissioned ? [claim("decommissioned", "end-of-life", { effectiveFrom: decommissioned })] : []),
  ];
}

/** Claim content without access dates, so an unchanged refresh writes nothing. */
const facts = (claims: readonly SupportContextClaim[] = []) =>
  JSON.stringify(
    [...claims].sort((a, b) => a.id.localeCompare(b.id)),
    (key, value: unknown) => (key === "accessedAt" ? undefined : value),
  );

/**
 * Replaces the claims of every stage on the pages. A runtime the vendor no longer lists keeps the
 * claims recorded for it.
 */
export function mergeClaims(registry: RegistryV2, { stages, accessedAt }: Awaited<ReturnType<typeof collect>>) {
  const fresh = new Map(stages.map((stage) => [stage.id, claimsFor(stage, accessedAt)]));
  const current = registry.supportContext?.claims ?? [];
  const kept = current.filter((claim) => !fresh.has(claim.id.slice(0, claim.id.lastIndexOf("."))));
  const claims = [...kept, ...[...fresh.values()].flat()];
  if (facts(claims) === facts(current)) return registry;
  return { ...registry, supportContext: { ...registry.supportContext, claims } };
}

export function coverageReport(
  selection: ServerlessSelection,
  result: Awaited<ReturnType<typeof collect>>,
  baseline: { eligibleKeys: string[]; coveredKeys: string[] },
  replayIdentical: boolean,
) {
  const covered = new Set(result.stages.map(({ key }) => key));
  const numerator = baseline.eligibleKeys.filter((key) => covered.has(key)).length;
  return metric({
    date: selection.capturedAt,
    selection: { path: SELECTION_PATH, digest: selection.digest },
    coverage: {
      numerator,
      denominator: baseline.eligibleKeys.length,
      growth: numerator - baseline.coveredKeys.length,
    },
    uniqueVerifiedFacts: result.stages.flatMap(({ key, deprecated, decommissioned }) => [
      ...(deprecated ? [{ key, event: "deprecation", date: deprecated }] : []),
      ...(decommissioned ? [{ key, event: "decommission", date: decommissioned }] : []),
    ]),
    unresolved: result.unresolved,
    freshness: { accessedAt: selection.capturedAt, maxAgeDays: 90 },
    precision: { basis: "recorded vendor table cells", ambiguousPromoted: 0 },
    replay: { identicalOnRepeat: replayIdentical },
  });
}

async function main(args: string[]) {
  const { values } = parseArgs({ args, options: { record: { type: "boolean" } } });
  const json = async <T>(path: string) => JSON.parse(await readFile(path, "utf8")) as T;
  const selection = await json<ServerlessSelection>(SELECTION_PATH);
  const registry = await json<RegistryV2>(REGISTRY_PATH);
  if (values.record) {
    const day = isoDate(new Date());
    const live = await scanCheckpoint(liveContext(), ".cache/serverless-lifecycle", day, REQUEST_CAP);
    const recorder = recordingContext(live);
    if (mergeClaims(registry, await collect(recorder.context)) === registry) {
      console.log("Serverless lifecycle stages are unchanged.");
      return;
    }
    const recording = recorder.recording("serverless-lifecycle");
    await writeRecording(RECORDING_PATH, recording);
    selection.capturedAt = recording.recordedAt;
    selection.inputs = (await readRecording(RECORDING_PATH)).responses.map(({ url, body }) => ({
      url,
      accessedAt: recording.recordedAt,
      sha256: sha256(body!),
      pointer: url === AZURE_URL ? "#languages-by-runtime-version" : "#support_schedule",
    }));
    selection.digest = selectionDigest(selection);
    await writeFile(SELECTION_PATH, `${JSON.stringify(selection, null, 2)}\n`);
  }
  const recording = await readRecording(RECORDING_PATH);
  const first = await collect(replayContext(recording));
  const second = await collect(replayContext(recording));
  const merged = mergeClaims(registry, first);
  if (merged !== registry) writeRegistry(REGISTRY_PATH, `${JSON.stringify(merged, null, 2)}\n`);
  const report = coverageReport(
    selection,
    first,
    await json(BASELINE_PATH),
    isDeepStrictEqual(first, second) && mergeClaims(merged, second) === merged,
  );
  await writeFile(COVERAGE_PATH, `${JSON.stringify(report, null, 2)}\n`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
