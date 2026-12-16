import type { CommandContext } from "../context.js";

export async function runVersions({
  positionals,
  values,
  io,
  format,
  colors,
  inputError,
}: Pick<CommandContext, "positionals" | "values" | "io" | "format" | "colors" | "inputError">): Promise<number> {
  const { supportedVersions } = await import("../../pick-version.js");
  const { predictions } = await import("../../predict.js");
  const { formatVersionsMarkdown, formatVersionsText } = await import("../format/versions.js");
  const purlArg = positionals[1];
  if (!purlArg) {
    return inputError(
      "invalid-purl",
      "Missing package argument.",
      "Usage: ebb versions <purl> [--as-of YYYY-MM-DD] [--lts-only]",
    );
  }

  const asOfArg = typeof values["as-of"] === "string" ? values["as-of"] : undefined;
  const ltsOnly = values["lts-only"] === true;
  const result = supportedVersions(purlArg, {
    ...(asOfArg === undefined ? {} : { asOf: asOfArg }),
    ...(ltsOnly ? { ltsOnly: true } : {}),
  });
  const predicted = result.purl
    ? predictions(result.purl).filter(({ dataVersion }) => dataVersion.replaceAll(".", "-") <= result.asOf)
    : [];

  if (format === "json") {
    io.stdout.write(`${JSON.stringify(predicted.length ? { ...result, predicted } : result, null, 2)}\n`);
  } else if (format === "markdown") {
    io.stdout.write(formatVersionsMarkdown(result, predicted));
  } else {
    io.stdout.write(formatVersionsText(result, predicted, colors));
  }

  return 0;
}
