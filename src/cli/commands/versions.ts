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
  const { releaseHistoryFor } = await import("../../release-history.js");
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
  const metadata = releaseHistoryFor(result.purl, result.asOf);
  const latest = new Map(metadata.history?.lines.map((line) => [line.id, line.latest]));
  const output = {
    ...result,
    ...metadata,
    lines: result.lines.map((line) => {
      const version = latest.get(line.id);
      return version === undefined ? line : { ...line, latest: version };
    }),
  };
  const predicted = result.purl
    ? predictions(result.purl).filter(({ dataVersion }) => dataVersion.replaceAll(".", "-") <= result.asOf)
    : [];

  if (format === "json") {
    io.stdout.write(`${JSON.stringify(predicted.length ? { ...output, predicted } : output, null, 2)}\n`);
  } else if (format === "markdown") {
    io.stdout.write(formatVersionsMarkdown(output, predicted));
  } else {
    io.stdout.write(formatVersionsText(output, predicted, colors));
  }

  return 0;
}
