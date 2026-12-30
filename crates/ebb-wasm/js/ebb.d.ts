export type CheckStatus = "ok" | "deprecated" | "unsupported" | "end-of-life" | "removed" | "scheduled" | "no-data";

export interface CheckOptions {
  asOf?: string;
  context?: Record<string, unknown>;
  lineStates?: readonly { purl: string; line: string; state: string; date: string; url: string; observed: string }[];
}

export interface CheckMatch {
  ruleId: string;
  event: Exclude<CheckStatus, "ok" | "no-data">;
  date: string | null;
  daysLeft: number | null;
  replacement: string | null;
  sources: { title: string; url: string; accessedAt: string }[];
  reviewedAt: string;
  [field: string]: unknown;
}

export interface CheckResult {
  status: CheckStatus | "version-dependent";
  version: string | null;
  matches: CheckMatch[];
  [field: string]: unknown;
}

export interface CheckAllError {
  status: "error";
  index: number;
  code: string;
  message: string;
}

export interface CheckAllResult {
  results: (CheckResult | CheckAllError)[];
  summary: { total: number; byStatus: Record<string, number>; byEvent: Record<string, number>; errors: number };
}

/** A registry rule, as written in `registry/<ecosystem>.json`. */
export interface Rule {
  id: string;
  ecosystem: string;
  purl: string;
  vers: string;
  event: string;
  severity: string;
  replacement?: string;
  deadline?: string;
  [field: string]: unknown;
}

export function check(purlOrName: string, version?: string, options?: CheckOptions | string): CheckResult;
export function checkAll(items: Iterable<{ purl: string; version: string }>, options?: CheckOptions): CheckAllResult;
export function rulesFor(purl: string, options?: { event?: string }): Rule[];
export function init(source: URL | string | Response): Promise<void>;
export function initSync(source: WebAssembly.Module | BufferSource): void;
