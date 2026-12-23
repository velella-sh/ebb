import { extractPurlAndVersion } from "../input.js";
import { writeCliError } from "../errors.js";
import type { CommandContext } from "../context.js";

export async function runDecisionDiff({
  positionals,
  values,
  io,
  json,
  format,
  inputError,
}: Pick<CommandContext, "positionals" | "values" | "io" | "json" | "format" | "inputError">): Promise<number> {
  const from = values.from as string | undefined;
  const to = values.to as string | undefined;
  const fromData = values["from-data"] as string | undefined;
  const toData = values["to-data"] as string | undefined;
  if (!positionals[1] || !from || !to || !fromData || !toData) {
    return inputError(
      "internal",
      "Missing arguments.",
      "Usage: ebb decision-diff <purl> [version] --from <date> --to <date> --from-data <snapshot> --to-data <snapshot>",
    );
  }

  const { decisionDiff, formatDecisionDiffText } = await import("../../decision-diff.js");
  try {
    const { purl, version } = extractPurlAndVersion(positionals[1], positionals[2]);
    const result = decisionDiff({
      purl,
      ...(version && { version }),
      from,
      to,
      snapshots: { from: fromData, to: toData },
    });
    io.stdout.write(format === "json" ? `${JSON.stringify(result, null, 2)}\n` : `${formatDecisionDiffText(result)}\n`);
    return 0;
  } catch (err) {
    return writeCliError(json ? io.stdout : io.stderr, err, { json, exit: 2, context: "Decision diff failed" });
  }
}
