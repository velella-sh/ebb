import { metric, metricItems } from "../metrics/header.js";
import { readFile } from "node:fs/promises";

/** Every action works on data or settings. None of them edits code. */
const actions = ["refresh-selection", "source-heal", "reset-cache", "switch-off"] as const;
export type FixAction = (typeof actions)[number];

export interface KnownFailure {
  id: string;
  signature: string;
  action: FixAction;
  /** A recorded failure line this entry must match; the tests replay it. */
  sample: string;
}

export interface FixRecord {
  workflow: string;
  runId: number;
  importer: string;
  /** The catalog entry, or "unknown" when nothing matched. */
  failure: string;
  action: FixAction;
}

export async function readCatalog(path = "tools/pipeline/known-failures.json"): Promise<KnownFailure[]> {
  return validateCatalog(JSON.parse(await readFile(path, "utf8")));
}

export function validateCatalog(value: unknown): KnownFailure[] {
  if (!Array.isArray(value)) throw new Error("The known failure catalog must be a list.");
  const ids = new Set<string>();
  return value.map((entry: Partial<KnownFailure> | null) => {
    if (
      !entry ||
      typeof entry.id !== "string" ||
      !/^[a-z0-9-]+$/u.test(entry.id) ||
      ids.has(entry.id) ||
      typeof entry.signature !== "string" ||
      typeof entry.sample !== "string" ||
      !actions.includes(entry.action as FixAction)
    )
      throw new Error(`Invalid known failure entry ${JSON.stringify(entry?.id ?? entry)}.`);
    ids.add(entry.id);
    new RegExp(entry.signature, "iu");
    return entry as KnownFailure;
  });
}

/** The first matching entry decides. An unknown failure always switches the importer off. */
export function diagnose(catalog: KnownFailure[], message: string): { failure: string; action: FixAction } {
  const hit = catalog.find(({ signature }) => new RegExp(signature, "iu").test(message));
  return hit ? { failure: hit.id, action: hit.action } : { failure: "unknown", action: "switch-off" };
}

export interface FixExecutors {
  refreshSelection(importer: string): Promise<void>;
  healSources(importer: string): Promise<void>;
  resetCache(importer: string): Promise<void>;
  switchOff(importer: string, reason: string): Promise<void>;
}

export async function applyFix(
  catalog: KnownFailure[],
  executors: FixExecutors,
  failed: { workflow: string; runId: number; importer: string; message: string },
): Promise<FixRecord> {
  const { failure, action } = diagnose(catalog, failed.message);
  const { importer } = failed;
  if (action === "refresh-selection") await executors.refreshSelection(importer);
  else if (action === "source-heal") await executors.healSources(importer);
  else if (action === "reset-cache") await executors.resetCache(importer);
  else await executors.switchOff(importer, failure === "unknown" ? "unknown failure" : failure);
  return { workflow: failed.workflow, runId: failed.runId, importer, failure, action };
}

/** Appends the action to the run record file so no repair is silent. */
export async function recordFix(record: FixRecord, path = "metrics/pipeline/fixes.json"): Promise<void> {
  const { writeFile } = await import("node:fs/promises");
  const existing = await readFile(path, "utf8").then(
    (text) => metricItems(text) as FixRecord[],
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "ENOENT") throw error;
      return [] as FixRecord[];
    },
  );
  await writeFile(path, `${JSON.stringify(metric([...existing, record]), null, 2)}\n`);
}
