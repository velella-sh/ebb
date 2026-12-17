import { formatReplacementText } from "../format/text.js";
import { formatReplacementMarkdown } from "../format/markdown.js";
import { extractPurlAndVersion } from "../input.js";
import type { CommandContext } from "../context.js";

export async function runReplacement({
  positionals,
  io,
  format,
  inputError,
}: Pick<CommandContext, "positionals" | "io" | "format" | "inputError">): Promise<number> {
  const { replacementFor } = await import("../../replacement.js");
  const purlArg = positionals[1];
  const versionArg = positionals[2];

  if (!purlArg) {
    return inputError("invalid-purl", "Missing package argument.", "Usage: ebb replacement <purl> [version]");
  }

  const { purl, version } = extractPurlAndVersion(purlArg, versionArg);
  if (!version) {
    return inputError("invalid-version", `Version is required for "${purlArg}".`);
  }

  const details = replacementFor(purl, version, { details: true });

  if (format === "json") {
    io.stdout.write(`${JSON.stringify({ purl, version, ...details }, null, 2)}\n`);
  } else if (format === "markdown") {
    io.stdout.write(formatReplacementMarkdown(purl, version, details));
  } else {
    io.stdout.write(formatReplacementText(purl, version, details));
  }

  return details.replacement ? 0 : 1;
}
