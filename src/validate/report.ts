import type { Diagnostic } from "./discover.js";

export type Format = "text" | "json" | "github";

function escapeData(text: string): string {
  return text.replaceAll("%", "%25").replaceAll("\r", "%0D").replaceAll("\n", "%0A");
}

function escapeProperty(text: string): string {
  return escapeData(text).replaceAll(":", "%3A").replaceAll(",", "%2C");
}

export function validationReport(format: Format, file: string, diagnostics: Diagnostic[]): string {
  const valid = diagnostics.length === 0;
  if (format === "json") return `${JSON.stringify({ valid, file, diagnostics }, null, 2)}\n`;
  if (valid) return `Valid: ${format === "github" ? escapeData(file) : file}\n`;
  return (
    diagnostics
      .map(({ file, line, id, pointer, message }) => {
        const detail = `[${id}] ${pointer || "(root)"} ${message}`;
        return format === "github"
          ? `::error file=${escapeProperty(file)},line=${line}::${escapeData(detail)}`
          : `${file}:${line}: ${detail}`;
      })
      .join("\n") + "\n"
  );
}
