import { writeCliError } from "../errors.js";
import type { CommandContext } from "../context.js";

export async function runDiff({
  positionals,
  values,
  io,
  json,
  format,
  enableColor,
}: Pick<CommandContext, "positionals" | "values" | "io" | "json" | "format" | "enableColor">): Promise<number> {
  const { diff, formatDiffMarkdown, formatDiffText } = await import("../../diff.js");
  const sinceArg = values.since as string | undefined;
  const fetchFlag = Boolean(values.fetch);
  let fromArg = positionals[1];
  let toArg = positionals[2];
  if (sinceArg) {
    fromArg = sinceArg;
    toArg = toArg ?? "active";
  }
  const ecoArg = values.ecosystem as string | undefined;

  try {
    const res = await diff(fromArg, toArg, { ecosystem: ecoArg, since: sinceArg, fetch: fetchFlag });
    if (format === "json") {
      io.stdout.write(`${JSON.stringify(res, null, 2)}\n`);
    } else if (format === "markdown") {
      io.stdout.write(formatDiffMarkdown(res));
    } else {
      io.stdout.write(`${formatDiffText(res, { color: enableColor })}\n`);
    }
    return 0;
  } catch (err) {
    return writeCliError(json ? io.stdout : io.stderr, err, {
      json,
      exit: 2,
      context: "Diff failed",
      legacyFields: {},
    });
  }
}
