import { formatRecentText } from "../format/text.js";
import { formatRecentMarkdown } from "../format/markdown.js";
import type { CommandContext } from "../context.js";

export async function runRecent({
  positionals,
  values,
  io,
  format,
  colors,
}: Pick<CommandContext, "positionals" | "values" | "io" | "format" | "colors">): Promise<number> {
  const withinArg = typeof values.within === "string" ? values.within : undefined;
  const ecoArg = typeof values.ecosystem === "string" ? values.ecosystem : undefined;
  const purlArg = typeof values.purl === "string" ? values.purl : positionals[1];
  const asOfArg = typeof values["as-of"] === "string" ? values["as-of"] : undefined;

  const { recent } = await import("../../recent.js");
  const result = recent({
    within: withinArg,
    ecosystem: ecoArg,
    purls: purlArg ? [purlArg] : undefined,
    asOf: asOfArg,
  });

  if (format === "json") {
    io.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (format === "markdown") {
    io.stdout.write(formatRecentMarkdown(result));
  } else {
    io.stdout.write(formatRecentText(result, { colors }));
  }

  return 0;
}
