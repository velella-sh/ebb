import { writeFile } from "node:fs/promises";
import type { DraftRegistry, ImporterContext } from "../types.js";

/** Counts for one importer run. Numbers only: no URLs, no response bodies. */
export interface ImporterRunSummary {
  version: 1;
  importer: string;
  ecosystem: string;
  observedAt: string;
  requests: number;
  bytes: number;
  candidates: number;
  drafts: number;
  promoted: number;
  carried: number;
  quarantined: number;
  failedGates: number;
}

const counters = [
  "requests",
  "bytes",
  "candidates",
  "drafts",
  "promoted",
  "carried",
  "quarantined",
  "failedGates",
] as const;

export interface RequestCounter {
  requests: number;
  bytes: number;
}

/** Wraps a context so each successful read is counted. The body is measured and passed on, never kept. */
export function countingContext(
  context: ImporterContext,
  counter: RequestCounter = { requests: 0, bytes: 0 },
): { context: ImporterContext; counter: RequestCounter } {
  return {
    counter,
    context: {
      ...context,
      async fetchText(url, options) {
        counter.requests += 1;
        const text = await context.fetchText(url, options);
        counter.bytes += Buffer.byteLength(text);
        return text;
      },
    },
  };
}

/** Builds the summary from a finished draft run. Later stages fill the outcome counts through `withOutcome`. */
export function summarize(drafts: DraftRegistry, counter: RequestCounter): ImporterRunSummary {
  const claims = drafts.supportContext?.claims.length ?? 0;
  return {
    version: 1,
    importer: drafts.importer,
    ecosystem: drafts.ecosystem,
    observedAt: drafts.observedAt,
    requests: counter.requests,
    bytes: counter.bytes,
    candidates: drafts.observedPurls?.length ?? drafts.rules.length + claims,
    drafts: drafts.rules.length + claims,
    promoted: 0,
    carried: 0,
    quarantined: 0,
    failedGates: 0,
  };
}

export function withOutcome(
  summary: ImporterRunSummary,
  outcome: Partial<Pick<ImporterRunSummary, "promoted" | "carried" | "quarantined" | "failedGates">>,
): ImporterRunSummary {
  return validateSummary({ ...summary, ...outcome });
}

/** Accepts only the fixed shape, so a summary can never carry free text such as a response body. */
export function validateSummary(value: unknown): ImporterRunSummary {
  const input = value as Record<string, unknown> | null;
  const expected = ["version", "importer", "ecosystem", "observedAt", ...counters];
  if (
    !input ||
    typeof input !== "object" ||
    input.version !== 1 ||
    Object.keys(input).sort().join() !== [...expected].sort().join()
  )
    throw new Error("Importer summary has an unexpected shape.");
  for (const key of ["importer", "ecosystem"] as const)
    if (typeof input[key] !== "string" || !/^[a-z0-9-]+$/u.test(input[key] as string))
      throw new Error(`Importer summary ${key} is invalid.`);
  if (typeof input.observedAt !== "string" || !Number.isFinite(Date.parse(input.observedAt)))
    throw new Error("Importer summary observedAt is invalid.");
  for (const key of counters)
    if (!Number.isSafeInteger(input[key]) || (input[key] as number) < 0)
      throw new Error(`Importer summary ${key} must be a non-negative integer.`);
  return input as unknown as ImporterRunSummary;
}

export async function writeSummary(path: string, summary: ImporterRunSummary): Promise<void> {
  await writeFile(path, `${JSON.stringify(validateSummary(summary), null, 2)}\n`);
}
