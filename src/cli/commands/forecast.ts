import type { RegistryV2Rule } from "../../registry.js";
import { formatForecastText } from "../format/text.js";
import { formatForecastMarkdown } from "../format/markdown.js";
import type { CommandContext } from "../context.js";

export async function runForecast({
  values,
  io,
  format,
  colors,
  json,
  inputError,
}: Pick<CommandContext, "json" | "values" | "io" | "format" | "colors" | "inputError">): Promise<number> {
  const { DEFAULT_FORECAST_MONTHS, buildForecast } = await import("../../forecast.js");
  const asOfArg = (values["as-of"] as string | undefined) ?? new Date().toISOString().slice(0, 10);
  let monthsArg = DEFAULT_FORECAST_MONTHS;
  if (values.months) {
    const m = Number.parseInt(values.months as string, 10);
    if (!Number.isFinite(m) || m < 1) {
      return inputError(
        "internal",
        "Invalid months argument.",
        json ? "Supply a positive integer." : 'Supply a positive integer, for example "ebb forecast --months 6".',
      );
    }
    monthsArg = m;
  }
  const ecoArg = values.ecosystem as string | undefined;
  const { BUNDLED_ECOSYSTEMS } = await import("../../data/ecosystems.js");
  const { loadEcosystemSync } = await import("../../data/load.js");

  const candidateRules: RegistryV2Rule[] = [];
  if (ecoArg) {
    const ecoLower = ecoArg.toLowerCase();
    if ((BUNDLED_ECOSYSTEMS as readonly string[]).includes(ecoLower)) {
      candidateRules.push(...loadEcosystemSync(ecoLower));
    }
  } else {
    for (const eco of BUNDLED_ECOSYSTEMS) {
      candidateRules.push(...loadEcosystemSync(eco));
    }
  }

  const scan = { root: ".", findings: [] };
  const forecastResult = buildForecast(scan, candidateRules, asOfArg, monthsArg);

  if (format === "json") {
    io.stdout.write(`${JSON.stringify(forecastResult, null, 2)}\n`);
  } else if (format === "markdown") {
    io.stdout.write(formatForecastMarkdown(forecastResult));
  } else {
    io.stdout.write(formatForecastText(forecastResult, { colors }));
  }

  return 0;
}
