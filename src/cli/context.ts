import type { parseArgs } from "node:util";
import type { EbbErrorCode } from "../errors.js";
import type { createColors } from "./format/color.js";

export interface CliIo {
  stdout: { write(str: string): unknown };
  stderr: { write(str: string): unknown };
  stdin?: AsyncIterable<string | Buffer>;
}

export const commandOptions = {
  json: { type: "boolean", default: false },
  format: { type: "string" },
  "as-of": { type: "string" },
  "lts-only": { type: "boolean", default: false },
  within: { type: "string" },
  "fail-within": { type: "string" },
  months: { type: "string" },
  countdown: { type: "boolean", default: false },
  "older-than": { type: "string" },
  "max-age": { type: "string" },
  ecosystem: { type: "string" },
  purl: { type: "string" },
  event: { type: "string" },
  signature: { type: "string" },
  "fail-on": { type: "string" },
  "fail-on-eol-found": { type: "boolean", default: false },
  lookahead: { type: "string" },
  "min-confidence": { type: "string" },
  check: { type: "boolean", default: false },
  rollback: { type: "boolean", default: false },
  "if-older-than": { type: "string" },
  channel: { type: "string" },
  "allow-downgrade": { type: "boolean", default: false },
  "data-version": { type: "string" },
  since: { type: "string" },
  fetch: { type: "boolean", default: false },
  color: { type: "boolean", default: false },
  "no-color": { type: "boolean", default: false },
  "no-hint": { type: "boolean", default: false },
  offline: { type: "boolean", default: false },
  from: { type: "string" },
  to: { type: "string" },
  "from-data": { type: "string" },
  "to-data": { type: "string" },
  delta: { type: "string" },
  base: { type: "string" },
  quiet: { type: "boolean", short: "q", default: false },
  "print-config": { type: "string" },
  "self-test": { type: "boolean", default: false },
  help: { type: "boolean", short: "h", default: false },
  version: { type: "boolean", short: "v", default: false },
} as const;

export const validateOptions = {
  kind: { type: "string" },
  format: { type: "string", default: "text" },
  help: { type: "boolean", short: "h" },
} as const;

export const conformanceOptions = {
  report: { type: "string", default: "conformance-report.json" },
  schemes: { type: "string" },
  profiles: { type: "string" },
  vectors: { type: "string" },
} as const;

export const sbomOptions = {
  out: { type: "string" },
  format: { type: "string" },
  predictions: { type: "boolean" },
  help: { type: "boolean", short: "h" },
} as const;

export const outputDefaults = { format: "text", "fail-on": "deprecated" } as const;

export interface CommandContext {
  first: string;
  positionals: string[];
  values: ReturnType<
    typeof parseArgs<{ options: typeof commandOptions; allowPositionals: true; strict: true }>
  >["values"];
  io: CliIo;
  json: boolean;
  format: "text" | "markdown" | "json" | "ical" | "openmetrics" | "xeol-json";
  enableColor: boolean;
  colors: ReturnType<typeof createColors>;
  noHint: boolean;
  failOn: string;
  minConfidence: string | undefined;
  fail: (error: unknown, exit?: 1 | 2, remedy?: string) => number;
  inputError: (code: EbbErrorCode, message: string, remedy?: string) => number;
}
