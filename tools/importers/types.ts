import type { ImageVariantTable } from "../../src/image-variants.js";
import type { CompatibilityTable } from "../../src/compat.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import type { SupportContextData } from "../../src/support-context.js";
import type { DeclaredIndexEntry } from "./declared-index.js";

/** Origin marker required by the shared rule schema until the gates assign a reviewer. */
export const DRAFT_REVIEWER = "ebb-importer";

/**
 * How an importer reaches the outside world. Importers get every byte through `fetchText`, so
 * tests replay recordings and no importer needs its own network code.
 */
export interface FetchOptions {
  /** Reject redirects, or allow one permanent redirect within the original HTTPS origin. */
  redirect?: "error" | "same-origin";
  /** Value for the `Accept` header, for sources that serve several formats from one URL. */
  accept?: string;
  /** Refresh a previously cached response before retrying a request. */
  refresh?: boolean;
  /**
   * When set, the request is POST with this UTF-8 body. Importers that need POST (for example the OSV
   * query API) pass a JSON string here; recordings key on the body so two POSTs to the same URL stay distinct.
   */
  body?: string;
}

export class ImporterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ImporterError";
  }
}

export interface ImporterContext {
  /** Returns a response body as text; throws an `ImporterError` unless the response is successful. */
  fetchText(url: string, options?: FetchOptions): Promise<string>;
  /** The moment of the run. It becomes each draft's `provenance.observedAt`. */
  readonly now: Date;
}

/** A rule as an importer produces it: everything except provenance, which the runner stamps. */
export type DraftRule = Omit<RegistryV2Rule, "provenance">;

export interface ImporterOutput {
  /** Complete v2 rules, not yet reviewed. */
  rules: DraftRule[];
  /** Context-specific claims that supplement or replace ordinary rules. */
  supportContext?: SupportContextData;
  /** What the importer skipped or could not decide, in a stable order, for the reviewer. */
  notes: string[];
  /** Validated declaration index entries awaiting promotion. */
  declarationEntries?: DeclaredIndexEntry[];
  /** Projects read at a release commit that no longer publish a declaration. */
  declarationsAbsent?: { component: string; commit: string }[];
  /** Package identities this run could evaluate for the removal comparison. */
  observedPurls?: string[];
  /** A discovered project name and the project whose metadata brought it into the scan. */
  dependencyParents?: Record<string, string>;
  /** Rows the importer read from its source, so zero drafts from a readable source is not a failure. */
  sourceRows?: number;
}

export interface Importer {
  /** Lowercase letters, numbers, and hyphens. Becomes `provenance.importer` and the command-line name. */
  readonly id: string;
  /** The registry the drafts belong to, for example `nodejs`. */
  readonly ecosystem: string;
  /** Upstream documents that directly publish the lifecycle facts being drafted. */
  readonly provenanceMethod?: "upstream";
  readonly description: string;
  /** The authoritative sources this importer reads. */
  readonly sources: readonly { title: string; url: string }[];
  /** Fetches, normalizes, and returns draft rules. It must not write files or read anything but `context`. */
  import(context: ImporterContext): Promise<ImporterOutput>;
}

/** Compatibility drafts are kept separate from registry.v2 lifecycle rules. */
export interface CompatibilityImporterOutput {
  table: CompatibilityTable;
  notes: string[];
}

export interface CompatibilityImporter {
  readonly format: "compatibility";
  readonly id: string;
  readonly ecosystem: string;
  readonly description: string;
  import(context: ImporterContext): Promise<CompatibilityImporterOutput>;
}

export interface ImageVariantsImporterOutput {
  table: ImageVariantTable;
  notes: string[];
}

export interface ImageVariantsImporter {
  readonly format: "image-variants";
  readonly id: string;
  readonly ecosystem: string;
  readonly description: string;
  import(context: ImporterContext): Promise<ImageVariantsImporterOutput>;
}

export type RegisteredImporter = Importer | CompatibilityImporter | ImageVariantsImporter;

/** What a run produces: drafts awaiting evidence verification. Importers never write the registry. */
export interface DraftRegistry {
  importer: string;
  ecosystem: string;
  observedAt: string;
  rules: RegistryV2Rule[];
  supportContext?: SupportContextData;
  notes: string[];
  declarationEntries?: DeclaredIndexEntry[];
  /** Projects read at a release commit that no longer publish a declaration. */
  declarationsAbsent?: { component: string; commit: string }[];
  /** Package identities this run could evaluate for the removal comparison. */
  observedPurls?: string[];
  /** A discovered project name and the project whose metadata brought it into the scan. */
  dependencyParents?: Record<string, string>;
  sourceRows?: number;
}

export async function fetchJson<T>(context: ImporterContext, url: string, options?: FetchOptions): Promise<T> {
  const text = await context.fetchText(url, options);
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new Error(`Response from ${url} is not valid JSON.`);
  }
}
