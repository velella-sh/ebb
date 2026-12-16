import { resolveCandidateRules } from "../../check-core.js";
import { formatCheckText } from "../format/text.js";
import { formatCheckMarkdown } from "../format/markdown.js";
import { extractPurlAndVersion } from "../input.js";
import { shouldFail } from "../severity.js";
import { filterResultByMinConfidence } from "../confidence.js";
import type { CommandContext } from "../context.js";

export async function runCheck({
  first,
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
  "first" | "positionals" | "values" | "io" | "format" | "colors" | "noHint" | "failOn" | "minConfidence" | "inputError"
>): Promise<number> {
  const { check } = await import("../../check.js");
  const { dataStatus } = await import("../../data-status.js");
  const isCheckSubcommand = first === "check";
  const purlArg = isCheckSubcommand ? positionals[1] : first;
  const versionArg = isCheckSubcommand ? positionals[2] : positionals[1];

  if (!purlArg) {
    return inputError("invalid-purl", "Missing package argument.", "Usage: ebb check <purl> [version]");
  }

  const { purl, version } = extractPurlAndVersion(purlArg, versionArg);
  if (!version) {
    return inputError("invalid-version", `Version is required for "${purlArg}".`);
  }

  const asOf = values["as-of"] as string | undefined;
  const rawResult = check(purl, version, asOf);
  const result = filterResultByMinConfidence(rawResult, minConfidence);
  const maxAgeArg = values["max-age"] ? Number.parseInt(values["max-age"] as string, 10) : undefined;
  const status = dataStatus({ now: asOf, maxAgeDays: maxAgeArg });

  if (format === "json") {
    io.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (format === "markdown") {
    io.stdout.write(formatCheckMarkdown(purl, version, result, { noHint, dataStatus: status }));
  } else {
    const noDeadlineRuleIds = result.matches.some(({ date }) => !date)
      ? new Set(
          resolveCandidateRules(purl)
            .filter(({ noDeadline }) => noDeadline !== undefined)
            .map(({ id }) => id),
        )
      : undefined;
    io.stdout.write(formatCheckText(purl, version, result, { colors, noHint, dataStatus: status, noDeadlineRuleIds }));
  }

  return shouldFail(result.status, failOn) ? 1 : 0;
}
