/** The reason codes Ebb's errors carry. Callers map them to their own failure classes; a code is never renamed. */
export const EBB_ERROR_CODES = [
  "invalid-purl",
  "invalid-version",
  "invalid-data-version",
  "data-unavailable",
  "data-update-failed",
  "invalid-date",
  "package-file-not-found",
  "rule-not-found",
  "internal",
  "offline",
  "no-network",
  "dns-failure",
  "proxy-error",
  "rate-limited",
  "cache-read-only",
] as const;
/** Machine-readable identifier for an Ebb error. */
export type EbbErrorCode = (typeof EBB_ERROR_CODES)[number];

/** Returns the documentation anchor link for a given Ebb error code. */
export function docsLink(code: EbbErrorCode): string {
  return `https://velella.sh/ebb/errors/#${code}`;
}

/**
 * An error with a stable reason code. Every error Ebb throws on purpose extends it.
 * @deprecated Import from `@velella/ebb` instead; subpath imports will be removed in 1.0.
 */
export class EbbError extends Error {
  readonly code: EbbErrorCode;

  constructor(code: EbbErrorCode, message: string) {
    const link = docsLink(code);
    const suffix = ` ${link}`;
    const formatted = new.target === EbbError && !message.endsWith(link) ? `${message}${suffix}` : message;
    super(formatted);
    this.name = "EbbError";
    this.code = code;
  }
}

const fixes: Record<EbbErrorCode, string> = {
  "invalid-purl": 'Supply a valid package URL such as "pkg:npm/request".',
  "invalid-version": "Supply a version in the scheme used by the package, either separately or in the PURL.",
  "invalid-data-version": "Supply a published data version such as 2026.12.04 or omit it to use the latest.",
  "data-unavailable": "Use the bundled data or run ebb update to populate the local cache.",
  "data-update-failed": "Check the update source or signature and retry.",
  "invalid-date": "Supply a real UTC calendar date in YYYY-MM-DD format.",
  "package-file-not-found": "Check the file path and reinstall @velella/ebb if bundled files are missing.",
  "rule-not-found": "Use ebb rules with the package identifier to find the registered rule ID.",
  internal: "Report the error at https://github.com/velella-sh/ebb/issues/new.",
  offline: "Remove --offline or EBB_OFFLINE to allow network updates.",
  "no-network": "Restore network access or run ebb update --from with a local bundle.",
  "dns-failure": "Check DNS and the hostname in the configured update URL.",
  "proxy-error": "Check the configured proxy URL and authentication.",
  "rate-limited": "Wait for the update host's rate limit to reset before retrying.",
  "cache-read-only": "Set EBB_DATA_DIR to a writable cache directory.",
};

/** @internal Normalized failure details for CLI and MCP presentation. */
export function errorDetails(error: unknown, remedy?: string) {
  const code =
    error instanceof EbbError
      ? error.code
      : error instanceof Error && "code" in error && error.code === "ENOENT"
        ? "package-file-not-found"
        : "internal";
  const docs = docsLink(code);
  let cause = error instanceof Error ? error.message : String(error);
  if (cause.endsWith(` ${docs}`)) cause = cause.slice(0, -docs.length - 1);
  const suggestedStep =
    error instanceof EbbError && "suggestedStep" in error && typeof error.suggestedStep === "string"
      ? error.suggestedStep
      : undefined;
  if (suggestedStep && cause.endsWith(` Suggested next step: ${suggestedStep}`)) {
    cause = cause.slice(0, -` Suggested next step: ${suggestedStep}`.length);
  }
  const message = cause.replace(/[\r\n]+/g, " ").trim();
  const fix = (remedy ?? suggestedStep ?? fixes[code]).replace(/[\r\n]+/g, " ").trim();
  return { code, message: message || "Unspecified error", fix, docs };
}

/** @internal Format the same three parts on each text surface. */
export function errorText({ message, fix, docs }: ReturnType<typeof errorDetails>): string {
  return `Error: ${message}\nFix: ${fix}\nDocs: ${docs}`;
}
