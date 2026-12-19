import { errorDetails, errorText, type EbbErrorCode } from "../errors.js";

const exitCodes: Record<EbbErrorCode, 1 | 2> = {
  "invalid-purl": 2,
  "invalid-version": 2,
  "invalid-data-version": 2,
  "data-unavailable": 2,
  "data-update-failed": 1,
  "invalid-date": 2,
  "package-file-not-found": 2,
  "rule-not-found": 2,
  internal: 2,
  offline: 1,
  "no-network": 1,
  "dns-failure": 1,
  "proxy-error": 1,
  "rate-limited": 1,
  "cache-read-only": 1,
};

export function writeCliError(
  stream: { write(text: string): unknown },
  error: unknown,
  options: {
    json?: boolean;
    remedy?: string;
    exit?: 1 | 2;
    context?: string;
    legacyFields?: Record<string, unknown>;
  } = {},
): number {
  const details = errorDetails(error, options.remedy);
  if (options.context) details.message = `${options.context}: ${details.message}`;
  if (options.json) {
    const body = options.legacyFields
      ? { ...options.legacyFields, ok: false, error: details.message, ...details }
      : details;
    stream.write(`${JSON.stringify(body)}\n`);
  } else {
    if (details.fix.startsWith("Usage: ebb ")) {
      details.fix = `Use "${details.fix.slice("Usage: ".length)}".`;
    } else if (details.code === "invalid-version" && !options.remedy) {
      details.fix += ' Example: "ebb check pkg:npm/request@2.88.2".';
    }
    stream.write(`${errorText(details)}\n`);
  }
  return options.exit ?? exitCodes[details.code];
}

export function wantsJson(args: readonly string[]): boolean {
  const end = args.indexOf("--");
  const flags = end === -1 ? args : args.slice(0, end);
  return flags.some(
    (arg, index) =>
      arg === "--json" ||
      arg.toLowerCase() === "--format=json" ||
      (arg === "--format" && flags[index + 1]?.toLowerCase() === "json"),
  );
}
