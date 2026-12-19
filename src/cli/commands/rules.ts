import { ruleOutput } from "../../data-update/rule-output.js";
import { formatRulesText } from "../format/text.js";
import { formatRulesMarkdown } from "../format/markdown.js";
import type { RuleEvent } from "../../rules-for.js";
import type { CommandContext } from "../context.js";

export async function runRules({
  positionals,
  values,
  io,
  format,
  inputError,
}: Pick<CommandContext, "positionals" | "values" | "io" | "format" | "inputError">): Promise<number> {
  const { rulesFor } = await import("../../rules-for.js");
  const purlArg = positionals[1];
  if (!purlArg) {
    return inputError("invalid-purl", "Missing package argument.", "Usage: ebb rules <purl> [--event <event>]");
  }

  const eventArg = typeof values.event === "string" ? (values.event as RuleEvent) : undefined;
  const rules = rulesFor(purlArg, eventArg ? { event: eventArg } : undefined);

  if (format === "json") {
    io.stdout.write(`${JSON.stringify(rules.map(ruleOutput), null, 2)}\n`);
  } else if (format === "markdown") {
    io.stdout.write(formatRulesMarkdown(purlArg, rules));
  } else {
    io.stdout.write(formatRulesText(purlArg, rules));
  }

  return 0;
}
