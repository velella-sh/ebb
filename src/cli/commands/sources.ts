import type { CommandContext } from "../context.js";

export async function runSources({
  positionals,
  values,
  io,
  format,
  colors,
  inputError,
}: Pick<CommandContext, "positionals" | "values" | "io" | "format" | "colors" | "inputError">): Promise<number> {
  const { sourcesOf } = await import("../../sources-of.js");
  const { formatSourcesMarkdown, formatSourcesText } = await import("../format/sources.js");
  const ruleId = positionals[1];
  if (!ruleId) {
    return inputError("rule-not-found", "Missing rule id argument.", "Usage: ebb sources <rule-id>");
  }

  const asOfArg = typeof values["as-of"] === "string" ? values["as-of"] : undefined;
  const result = sourcesOf(ruleId, { asOf: asOfArg });

  if (format === "json") {
    io.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (format === "markdown") {
    io.stdout.write(formatSourcesMarkdown(result));
  } else {
    io.stdout.write(formatSourcesText(result, { colors }));
  }

  return 0;
}
