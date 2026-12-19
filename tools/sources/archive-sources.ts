import { writeRegistry, isSharded } from "../build/registry-shards.js";
import { readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { validateRegistryV2 } from "../../src/registry.js";
import type { RegistryV2, RegistryV2Rule } from "../../src/registry.js";
import { isRegistryFile } from "../../src/rule-lint.js";
import { hasArchiveReference } from "./archive-reference.js";
import { createArchiveVerifier } from "./archive-verify.js";
import { DRAFT_REVIEWER, type DraftRegistry } from "../importers/types.js";

export const ARCHIVE_REPORT_SCHEMA = "ebb.archive-report.v1" as const;
export const WAYBACK_SAVE_BASE = "https://web.archive.org/save/";
export const WAYBACK_AVAILABILITY_BASE = "https://archive.org/wayback/available";

export async function archiveSource(url: string, fetchFn: typeof fetch = fetch): Promise<void> {
  const source = new URL(url);
  source.hash = "";
  if (source.protocol !== "https:" || source.username || source.password)
    throw new Error(`Not an HTTPS source: ${url}`);
  const response = await fetchFn(`${WAYBACK_SAVE_BASE}${source.href}`, { redirect: "manual" });
  await response.body?.cancel();
  if (!response.ok && response.status !== 302 && response.status !== 301) {
    throw new Error(`Wayback capture request for ${url} returned HTTP ${response.status}.`);
  }
}

export interface ArchiveCoverage {
  schemaVersion: typeof ARCHIVE_REPORT_SCHEMA;
  measuredAt: string;
  totalSources: number;
  archivedSources: number;
  coveragePercentage: number;
  targetMet: boolean;
  unarchived: string[];
  ecosystems: Record<string, { rules: number; sources: number; archived: number; coveragePercentage: number }>;
}

const percentage = (archived: number, sources: number): number =>
  sources === 0 ? 100 : Number(((archived / sources) * 100).toFixed(2));

export function calculateArchiveCoverage(
  registries: Array<{ name: string; rules: RegistryV2Rule[] }>,
): ArchiveCoverage {
  const unarchived = new Set<string>();
  const ecosystems: ArchiveCoverage["ecosystems"] = {};
  let totalSources = 0;
  let archivedSources = 0;
  for (const { name, rules } of registries) {
    let sources = 0;
    let archived = 0;
    for (const rule of rules) {
      for (const source of rule.sources) {
        sources++;
        if (hasArchiveReference(source.archiveUrl, source.archivedAt)) archived++;
        else unarchived.add(source.url);
      }
    }
    ecosystems[name] = { rules: rules.length, sources, archived, coveragePercentage: percentage(archived, sources) };
    totalSources += sources;
    archivedSources += archived;
  }
  return {
    schemaVersion: ARCHIVE_REPORT_SCHEMA,
    measuredAt: new Date().toISOString(),
    totalSources,
    archivedSources,
    coveragePercentage: percentage(archivedSources, totalSources),
    targetMet: archivedSources === totalSources,
    unarchived: [...unarchived].sort(),
    ecosystems,
  };
}

type ArchiveFields = { archiveUrl?: string; archivedAt?: string };
type RegistryFile = { path: string; registry: RegistryV2; draft?: DraftRegistry };

async function loadRegistries(root: string): Promise<RegistryFile[]> {
  const files = (await readdir(resolve(root, "registry"))).filter(isRegistryFile).sort();
  return Promise.all(
    files.map(async (file) => {
      const path = resolve(root, "registry", file);
      const registry = JSON.parse(await readFile(path, "utf8")) as RegistryV2;
      validateRegistryV2(registry);
      return { path, registry };
    }),
  );
}

async function loadDraft(path: string): Promise<RegistryFile> {
  const draft = JSON.parse(await readFile(path, "utf8")) as DraftRegistry;
  const registry = validateRegistryV2({
    schemaVersion: "ebb.registry.v2",
    ecosystem: draft.ecosystem,
    rules: draft.rules,
  });
  if (
    !draft.importer ||
    !Array.isArray(draft.notes) ||
    registry.rules.some((rule) => rule.provenance.reviewer !== DRAFT_REVIEWER)
  ) {
    throw new Error(`Expected an unreviewed importer draft at ${path}.`);
  }
  return { path, registry, draft };
}

function coverage(files: RegistryFile[]): ArchiveCoverage {
  return calculateArchiveCoverage(files.map(({ registry }) => ({ name: registry.ecosystem, rules: registry.rules })));
}

interface BackfillOptions {
  root?: string;
  draftFile?: string;
  dryRun?: boolean;
  source?: string;
  offset?: number;
  maxSources?: number;
  requestLimit?: number;
  requestsPerMinute?: number;
  progressPath?: string;
  submit?: boolean;
  verify?: Awaited<ReturnType<typeof createArchiveVerifier>>;
}

/** Write only the archive fields of sources with an indexed capture that replays at the exact timestamp. */
export async function backfillArchiveUrls(options: BackfillOptions = {}) {
  const root = options.root ?? process.cwd();
  const files = options.draftFile ? [await loadDraft(resolve(root, options.draftFile))] : await loadRegistries(root);
  const lockPath = resolve(root, "registry/sources.lock.json");
  const lock = options.draftFile
    ? { sources: {} }
    : (JSON.parse(await readFile(lockPath, "utf8")) as { sources: Record<string, ArchiveFields> });
  const pending = new Map<string, Array<{ file: RegistryFile; source: RegistryV2Rule["sources"][number] }>>();
  for (const file of files) {
    for (const rule of file.registry.rules) {
      for (const source of rule.sources) {
        if (options.source && source.url !== options.source) continue;
        if (hasArchiveReference(source.archiveUrl, source.archivedAt)) continue;
        const key = JSON.stringify([source.url, source.accessedAt]);
        const entries = pending.get(key) ?? [];
        entries.push({ file, source });
        pending.set(key, entries);
      }
    }
  }
  if (options.source && pending.size === 0) throw new Error(`No pending registry evidence for ${options.source}.`);
  const verify =
    options.verify ??
    (await createArchiveVerifier({
      ...(options.requestsPerMinute === undefined ? {} : { requestsPerMinute: options.requestsPerMinute }),
      ...(options.progressPath === undefined ? {} : { progressPath: options.progressPath }),
      ...(options.requestLimit === undefined ? {} : { requestLimit: options.requestLimit }),
      requestCapture: archiveSource,
    }));
  const updated = new Set<RegistryFile>();
  const updatedLock = new Set<string>();
  const distant = new Map<string, number>();
  const failures = new Map<string, string>();
  const batches = [...pending.values()];
  const offset = pending.size === 0 ? 0 : (options.offset ?? 0) % pending.size;
  const selected = [...batches.slice(offset), ...batches.slice(0, offset)].slice(0, options.maxSources ?? Infinity);

  for (const entries of selected) {
    const source = entries[0]!.source;
    if (!source.accessedAt) throw new Error(`Missing source access date for ${source.url}.`);
    const locked = lock.sources[source.url];
    const known = hasArchiveReference(locked?.archiveUrl, locked?.archivedAt) ? locked?.archiveUrl : source.archiveUrl;
    try {
      const result = await verify(source.url, source.accessedAt, known, options.submit ?? false);
      if (result.kind === "none") {
        failures.set(source.url, "No verified Wayback capture.");
        continue;
      }
      const { archiveUrl, archivedAt } = result;
      for (const entry of entries) {
        Object.assign(entry.source, { archiveUrl, archivedAt });
        updated.add(entry.file);
      }
      if (locked && !hasArchiveReference(locked.archiveUrl, locked.archivedAt)) {
        Object.assign(locked, { archiveUrl, archivedAt });
        updatedLock.add(source.url);
      }
      const daysAway = Math.abs(Date.parse(archivedAt) - Date.parse(source.accessedAt)) / 86_400_000;
      if (daysAway > 30) distant.set(source.url, Math.max(distant.get(source.url) ?? 0, daysAway));
    } catch (error) {
      const message = (error as Error).message;
      failures.set(source.url, message);
      if (/HTTP 429|budget exhausted/.test(message)) break;
    }
  }
  if (!options.dryRun) {
    // Save the verified lock first so an interrupted run can reuse its captures on retry.
    if (updatedLock.size) await writeRegistryDocument(lockPath, lock);
    for (const file of updated) await writeRegistryDocument(file.path, file.draft ?? file.registry);
  }
  return {
    updatedRegistries: updated.size,
    updatedLockEntries: updatedLock.size,
    coverage: coverage(files),
    failures: Object.fromEntries(failures),
    capturesOver30Days: Object.fromEntries(distant),
  };
}

async function writeRegistryDocument(path: string, value: unknown): Promise<void> {
  if (isSharded(path)) return writeRegistry(path, JSON.stringify(value, null, 2) + "\n");
  const temporary = `${path}.${process.pid}.tmp`;
  try {
    await writeFile(temporary, `${JSON.stringify(value, null, 2)}\n`);
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

export function formatArchiveCoverageMarkdown(report: ArchiveCoverage): string {
  const lines = [
    "# Evidence Source Archive Coverage Report",
    "",
    `Verified references: ${report.archivedSources}/${report.totalSources} source rows (${report.coveragePercentage}%).`,
    "",
    "| Ecosystem | Rules | Sources | Archived | Coverage |",
    "| --- | ---: | ---: | ---: | ---: |",
  ];
  for (const [name, stats] of Object.entries(report.ecosystems).sort(([a], [b]) => a.localeCompare(b))) {
    lines.push(`| ${name} | ${stats.rules} | ${stats.sources} | ${stats.archived} | ${stats.coveragePercentage}% |`);
  }
  return `${lines.join("\n")}\n`;
}

function integer(text: string | undefined, name: string, minimum: number): number | undefined {
  if (text === undefined) return undefined;
  const value = Number(text);
  if (!/^\d+$/.test(text) || !Number.isSafeInteger(value) || value < minimum)
    throw new Error(`Invalid ${name}: ${text}.`);
  return value;
}

export async function main(args = process.argv.slice(2)): Promise<number> {
  const { values } = parseArgs({
    args,
    options: {
      report: { type: "boolean" },
      coverage: { type: "boolean" },
      markdown: { type: "boolean" },
      backfill: { type: "boolean" },
      draft: { type: "string" },
      submit: { type: "boolean" },
      "dry-run": { type: "boolean" },
      out: { type: "string" },
      progress: { type: "string" },
      source: { type: "string" },
      offset: { type: "string" },
      "max-sources": { type: "string" },
      "max-requests": { type: "string" },
      "requests-per-minute": { type: "string" },
    },
  });
  const backfillOptions: BackfillOptions = { submit: values.submit ?? false, dryRun: values["dry-run"] ?? false };
  const offset = integer(values.offset, "offset", 0);
  const limit = integer(values["max-sources"], "max-sources", 1);
  const rate = integer(values["requests-per-minute"], "requests-per-minute", 1);
  const budget = integer(values["max-requests"], "max-requests", 1);
  if (values.draft !== undefined) {
    if (!values.backfill) throw new Error("--draft requires --backfill.");
    backfillOptions.draftFile = values.draft;
  }
  if (offset !== undefined) backfillOptions.offset = offset;
  if (limit !== undefined) backfillOptions.maxSources = limit;
  if (rate !== undefined) backfillOptions.requestsPerMinute = rate;
  if (budget !== undefined) backfillOptions.requestLimit = budget;
  if (values.progress !== undefined) backfillOptions.progressPath = values.progress;
  if (values.source !== undefined) backfillOptions.source = values.source;
  const result = values.backfill ? await backfillArchiveUrls(backfillOptions) : undefined;
  const report = result?.coverage ?? coverage(await loadRegistries(process.cwd()));
  if (values.markdown) console.log(formatArchiveCoverageMarkdown(report));
  else
    console.log(
      `Archive coverage ${report.archivedSources}/${report.totalSources} source rows (${report.coveragePercentage}%).`,
    );
  if (result)
    console.log(
      `Updated ${result.updatedRegistries} ${values.draft ? "draft files" : "registries"} and ${result.updatedLockEntries} lock entries.`,
    );
  if (values.out) await writeFile(values.out, `${JSON.stringify(result ?? report, null, 2)}\n`);
  return report.targetMet ? 0 : 1;
}

if (process.argv[1] !== undefined && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().then(
    (code) => process.exit(code),
    (error: unknown) => {
      console.error((error as Error).message);
      process.exit(2);
    },
  );
}
