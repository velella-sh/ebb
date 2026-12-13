import type { CheckAllItem, CheckAllResult } from "./check-all-core.js";
import type { CheckOptions, CheckResult } from "./check-core.js";
import { createEbb } from "./create.js";
import { EbbError } from "./errors.js";
import { parsePurl, purlIdentity } from "./purl.js";
import { REGISTRY_V2_SCHEMA_VERSION, isIsoDate, registryV2Issues } from "./registry.js";
import type { RegistryV2Rule } from "./registry.js";

/** One validation failure, located by an RFC 6901 JSON Pointer into the document. */
export interface LifecycleDocumentIssue {
  readonly pointer: string;
  readonly message: string;
}

/** Thrown when a CLE or OpenEoX document is invalid. No rules are produced. */
export class LifecycleDocumentError extends EbbError {
  readonly issues: readonly LifecycleDocumentIssue[];

  constructor(format: "CLE" | "OpenEoX", issues: readonly LifecycleDocumentIssue[]) {
    const shown = issues
      .slice(0, 5)
      .map(({ pointer, message }) => `${pointer === "" ? "/" : pointer}: ${message}`)
      .join("; ");
    const more = issues.length > 5 ? `; and ${issues.length - 5} more` : "";
    super("data-unavailable", `Invalid ${format} document (${issues.length} problem(s)): ${shown}${more}`);
    this.name = "LifecycleDocumentError";
    this.issues = issues;
  }
}

/** A statement in a valid document that produced no rule, with the reason. */
export interface SkippedLifecycleStatement {
  readonly pointer: string;
  readonly reason: string;
}

/** Options shared by the CLE and OpenEoX readers. */
export interface ReadLifecycleDocumentOptions {
  /** HTTPS URL the document was read from. It becomes the evidence URL of every rule. */
  readonly source: string;
  /** UTC day `YYYY-MM-DD` that separates past from future dates. Defaults to today. */
  readonly asOf?: string;
}

/** The normalized rules of a document, matched with the same result shape as `check()`. */
export interface LifecycleDocumentRead {
  readonly format: "cle" | "openeox";
  /** Component identities declared by the document, without versions. */
  readonly identifiers: readonly string[];
  /** Day of the document's `updatedAt` or newest `last_updated`. */
  readonly updatedAt: string;
  /** The day used to classify dates, and the default day for `check` and `checkAll`. */
  readonly asOf: string;
  readonly rules: readonly RegistryV2Rule[];
  readonly skipped: readonly SkippedLifecycleStatement[];
  /** Same result as `check()`, computed from this document's rules only. */
  check(purl: string, version: string, options?: CheckOptions): CheckResult;
  /** Same result as `checkAll()`, computed from this document's rules only. */
  checkAll(items: Iterable<CheckAllItem>): CheckAllResult;
}

export const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

export function pointerOf(...path: (string | number)[]): string {
  return path.map((part) => `/${String(part).replaceAll("~", "~0").replaceAll("/", "~1")}`).join("");
}

/** A UTC timestamp `YYYY-MM-DDTHH:MM:SS[.fff]Z` naming a real day. */
export function isUtcTimestamp(value: unknown): value is string {
  return (
    typeof value === "string" &&
    /^\d{4}-\d{2}-\d{2}T([01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.\d+)?Z$/u.test(value) &&
    isIsoDate(value.slice(0, 10))
  );
}

export function parseJsonInput(input: unknown, format: "CLE" | "OpenEoX"): unknown {
  let value = input;
  if (input instanceof Uint8Array) value = new TextDecoder().decode(input);
  if (typeof value === "string") {
    try {
      value = JSON.parse(value);
    } catch {
      throw new LifecycleDocumentError(format, [{ pointer: "", message: "the text is not valid JSON" }]);
    }
  }
  return value;
}

export function readerOptions(options: ReadLifecycleDocumentOptions | undefined): { source: string; asOf: string } {
  const source = options?.source;
  if (typeof source !== "string" || !URL.canParse(source)) {
    throw new EbbError("data-unavailable", "Pass options.source: the HTTPS URL the document was read from.");
  }
  const url = new URL(source);
  if (url.protocol !== "https:" || url.username || url.password) {
    throw new EbbError("data-unavailable", "options.source must be an HTTPS URL without credentials.");
  }
  const asOf = options?.asOf ?? new Date().toISOString().slice(0, 10);
  if (!isIsoDate(asOf)) throw new EbbError("invalid-date", "options.asOf must be a UTC day written as YYYY-MM-DD.");
  return { source: url.href, asOf };
}

/** Validate a component identifier and drop version, qualifiers and subpath. */
export function componentIdentity(value: string): string | undefined {
  if (!value.startsWith("pkg:")) return undefined;
  try {
    return purlIdentity(parsePurl(value));
  } catch {
    return undefined;
  }
}

function hash(text: string): string {
  let a = 0xcbf29ce484222325n;
  for (const byte of new TextEncoder().encode(text)) a = ((a ^ BigInt(byte)) * 0x100000001b3n) & 0xffffffffffffffffn;
  return a.toString(16).padStart(16, "0");
}

export interface DraftFields {
  readonly format: "cle" | "openeox";
  readonly purl: string;
  readonly vers: string;
  readonly event: RegistryV2Rule["event"];
  readonly deadline: string;
  readonly key: string;
  readonly label: string;
  readonly summary: string;
  readonly sources: RegistryV2Rule["sources"];
  readonly observedAt: string;
  readonly extension?: Record<string, unknown>;
  readonly extensionName: "x-cle" | "x-openeox";
}

/** Build one rule and return it with the registry problems it has. */
export function draftRule(fields: DraftFields): { rule: RegistryV2Rule; problems: string[] } {
  const parsed = parsePurl(fields.purl);
  const slug =
    [parsed.namespace, parsed.name]
      .filter(Boolean)
      .join("-")
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, "-")
      .replace(/^-|-$/gu, "") || "component";
  const scheduled = fields.event === "scheduled-end-of-life";
  const rule: RegistryV2Rule = {
    id: `${parsed.type}.${fields.format}.${slug}.${hash(`${fields.purl}\n${fields.vers}\n${fields.key}`).slice(0, 16)}`,
    ecosystem: parsed.type,
    purl: fields.purl,
    vers: fields.vers,
    event: fields.event,
    title: fields.label,
    summary: fields.summary,
    severity:
      scheduled || fields.event === "end-of-active-support" || fields.event === "end-of-extended-support"
        ? "low"
        : "medium",
    deadline: fields.deadline,
    sources: [...fields.sources],
    provenance: {
      observedAt: fields.observedAt,
      reviewedAt: fields.observedAt,
      reviewer: "ebb-reader",
      method: "upstream",
    },
    ...(fields.extension ? { [fields.extensionName]: fields.extension } : {}),
  };
  const problems = registryV2Issues({
    schemaVersion: REGISTRY_V2_SCHEMA_VERSION,
    ecosystem: rule.ecosystem,
    rules: [rule],
  });
  return { rule, problems };
}

export function finishRead(
  format: "cle" | "openeox",
  identifiers: readonly string[],
  updatedAt: string,
  asOf: string,
  rules: readonly RegistryV2Rule[],
  skipped: readonly SkippedLifecycleStatement[],
): LifecycleDocumentRead {
  let client: ReturnType<typeof createEbb> | undefined;
  const ebb = () =>
    (client ??= createEbb({ ecosystems: [{ rules: rules.map((rule) => structuredClone(rule)) }], asOf }));
  return {
    format,
    identifiers,
    updatedAt,
    asOf,
    rules,
    skipped,
    check: ((purl: string, version: string, options?: CheckOptions) =>
      ebb().check(purl, version, options)) as LifecycleDocumentRead["check"],
    checkAll: (items) => ebb().checkAll(items),
  };
}
