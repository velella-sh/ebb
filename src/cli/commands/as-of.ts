import { formatCheckText } from "../format/text.js";
import { formatCheckMarkdown } from "../format/markdown.js";
import { extractPurlAndVersion } from "../input.js";
import { shouldFail } from "../severity.js";
import { filterResultByMinConfidence } from "../confidence.js";
import type { CommandContext } from "../context.js";

export async function runAsOf({
  positionals,
  values,
  io,
  format,
  colors,
  noHint,
  failOn,
  minConfidence,
  inputError,
}: Pick<
  CommandContext,
  "positionals" | "values" | "io" | "format" | "colors" | "noHint" | "failOn" | "minConfidence" | "inputError"
>): Promise<number> {
  const { asOf } = await import("../../as-of.js");
  const { dataStatus } = await import("../../data-status.js");
  const dateArg = positionals[1];
  const purlArg = positionals[2];
  const versionArg = positionals[3];

  if (!dateArg || !purlArg) {
    return inputError("invalid-date", "Missing arguments.", "Usage: ebb as-of <YYYY-MM-DD> <purl> [version]");
  }

  const { purl, version } = extractPurlAndVersion(purlArg, versionArg);
  if (!version) {
    return inputError("invalid-version", `Version is required for "${purlArg}".`);
  }

  const client = asOf(dateArg);
  const rawResult = client.check(purl, version);
  const result = filterResultByMinConfidence(rawResult, minConfidence);
  const maxAgeArg = values["max-age"] ? Number.parseInt(values["max-age"] as string, 10) : undefined;
  const status = dataStatus({ now: dateArg, maxAgeDays: maxAgeArg });

  if (format === "json") {
    io.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (format === "markdown") {
    io.stdout.write(formatCheckMarkdown(purl, version, result, { noHint, dataStatus: status }));
  } else {
    io.stdout.write(formatCheckText(purl, version, result, { colors, noHint, dataStatus: status }));
  }

  return shouldFail(result.status, failOn) ? 1 : 0;
}
