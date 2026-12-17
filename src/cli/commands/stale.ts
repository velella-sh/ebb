import { formatStaleMarkdown } from "../format/markdown.js";
import type { CommandContext } from "../context.js";

export async function runStale({
  values,
  io,
  format,
}: Pick<CommandContext, "values" | "io" | "format">): Promise<number> {
  const { formatStaleText, stale } = await import("../../stale.js");
  const asOfArg = typeof values["as-of"] === "string" ? values["as-of"] : undefined;
  const olderThanArg = typeof values["older-than"] === "string" ? values["older-than"] : undefined;
  const soonWithinArg = typeof values.within === "string" ? values.within : undefined;

  const result = stale({
    asOf: asOfArg,
    olderThan: olderThanArg,
    soonWithin: soonWithinArg,
  });

  if (format === "json") {
    io.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (format === "markdown") {
    io.stdout.write(formatStaleMarkdown(result));
  } else {
    io.stdout.write(formatStaleText(result));
  }

  return result.counts.stale > 0 ? 1 : 0;
}
