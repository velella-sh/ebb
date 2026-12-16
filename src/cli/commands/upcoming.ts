import { formatUpcomingText } from "../format/text.js";
import { formatUpcomingMarkdown } from "../format/markdown.js";
import type { CommandContext } from "../context.js";

export async function runUpcoming({
  positionals,
  values,
  io,
  format,
  enableColor,
  colors,
}: Pick<CommandContext, "positionals" | "values" | "io" | "format" | "enableColor" | "colors">): Promise<number> {
  const { upcoming } = await import("../../upcoming.js");
  const withinArg = typeof values.within === "string" ? values.within : undefined;
  const ecoArg = typeof values.ecosystem === "string" ? values.ecosystem : undefined;
  const purlArg = typeof values.purl === "string" ? values.purl : positionals[1];
  const asOfArg = typeof values["as-of"] === "string" ? values["as-of"] : undefined;

  if (format === "ical") {
    const { toICal } = await import("../../export/ical.js");
    const icalText = toICal({
      within: withinArg,
      ecosystem: ecoArg,
      purl: purlArg ? [purlArg] : undefined,
      asOf: asOfArg,
    });
    io.stdout.write(icalText);
    return 0;
  }

  const result = upcoming({
    within: withinArg,
    ecosystem: ecoArg,
    purls: purlArg ? [purlArg] : undefined,
    asOf: asOfArg,
  });

  if (values.countdown) {
    const { buildCountdownRowsFromUpcoming, renderCountdownJson, runCountdown } = await import("../../countdown.js");
    const asOfDate = result.asOf;
    const nowMs = Date.parse(`${asOfDate}T00:00:00Z`);
    if (format === "json") {
      const rows = buildCountdownRowsFromUpcoming(result.items, { now: nowMs });
      io.stdout.write(`${renderCountdownJson(rows, nowMs)}\n`);
    } else {
      await runCountdown({
        upcoming: result,
        now: nowMs,
        asOf: asOfDate,
        color: enableColor,
        noAnimation: !Boolean(process.stdout.isTTY),
        io: {
          isTTY: Boolean(process.stdout.isTTY),
          write: (s) => io.stdout.write(s),
          setInterval: (cb, ms) => setInterval(cb, ms),
          clearInterval: (h) => clearInterval(h as ReturnType<typeof setInterval>),
          onInterrupt: (h) => {
            process.on("SIGINT", h);
            return () => process.off("SIGINT", h);
          },
        },
      });
    }
  } else if (format === "json") {
    io.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else if (format === "markdown") {
    io.stdout.write(formatUpcomingMarkdown(result));
  } else if (format === "openmetrics") {
    const maxAgeArg = values["max-age"] ? Number.parseInt(values["max-age"] as string, 10) : undefined;
    const { dataStatus } = await import("../../data-status.js");
    const status = dataStatus({ now: result.asOf, maxAgeDays: maxAgeArg });
    const { formatUpcomingOpenMetrics } = await import("../format/openmetrics.js");
    io.stdout.write(formatUpcomingOpenMetrics(result, { dataStatus: status, asOf: result.asOf }));
  } else {
    io.stdout.write(formatUpcomingText(result, { colors }));
  }

  if (typeof values["fail-within"] === "string") {
    const { parseWithinWindow } = await import("../../upcoming.js");
    const parsedFail = parseWithinWindow(values["fail-within"] as string, result.asOf);
    const hasFailing = result.items.some((item) => item.deadline >= result.asOf && item.deadline <= parsedFail.until);
    return hasFailing ? 1 : 0;
  }

  return 0;
}
