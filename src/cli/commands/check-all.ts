import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CheckAllItem } from "../../check-all.js";
import { formatCheckAllText } from "../format/text.js";
import { formatTimelineView } from "../format/timeline.js";
import { readLineStates } from "../line-states.js";
import { formatCheckAllMarkdown } from "../format/markdown.js";
import { parseCheckAllInput } from "../input.js";
import { shouldFail } from "../severity.js";
import { readStream } from "../stdin.js";
import { filterCheckAllByMinConfidence } from "../confidence.js";
import type { CommandContext } from "../context.js";

export async function runCheckAll({
  positionals,
  values,
  io,
  format,
  colors,
  noHint,
  failOn,
  minConfidence,
  inputError,
}: Pick<
  CommandContext,
  "positionals" | "values" | "io" | "format" | "colors" | "noHint" | "failOn" | "minConfidence" | "inputError"
>): Promise<number> {
  const { checkAll } = await import("../../check-all.js");
  const { dataStatus } = await import("../../data-status.js");
  const { formatCheckAllOpenMetrics } = await import("../format/openmetrics.js");
  const linesFile = values.lines;
  if (linesFile !== undefined && format !== "text" && format !== "json") {
    return inputError("internal", "--lines needs text or JSON output.");
  }
  const fileArgs = positionals.slice(1);
  const items: CheckAllItem[] = [];

  const processCheckAllContent = (content: string) => {
    items.push(...parseCheckAllInput(content));
  };

  if (fileArgs.length === 1 && fileArgs[0] === "-") {
    if (!io.stdin) {
      return inputError(
        "package-file-not-found",
        "No stdin stream available.",
        "Pass a readable file or provide input on stdin.",
      );
    }
    const content = await readStream(io.stdin);
    processCheckAllContent(content);
  } else if (fileArgs.length > 0) {
    for (const fileArg of fileArgs) {
      try {
        const content = readFileSync(resolve(process.cwd(), fileArg), "utf8");
        processCheckAllContent(content);
      } catch (err) {
        return inputError(
          "package-file-not-found",
          `Reading file "${fileArg}": ${err instanceof Error ? err.message : String(err)}`,
          "Check the file path, permissions, and contents.",
        );
      }
    }
  } else {
    if (process.stdin.isTTY) {
      return inputError(
        "package-file-not-found",
        "Missing input file or piped data.",
        "Usage: ebb check-all <file...> or cat <file> | ebb check-all",
      );
    }
    if (!io.stdin) {
      return inputError(
        "package-file-not-found",
        "No stdin stream available.",
        "Pass a readable file or provide input on stdin.",
      );
    }
    const content = await readStream(io.stdin);
    processCheckAllContent(content);
  }
  if (items.length === 0) {
    if (format === "json") {
      io.stdout.write(
        JSON.stringify(
          {
            results: [],
            summary: {
              total: 0,
              byStatus: {
                ok: 0,
                deprecated: 0,
                unsupported: 0,
                "end-of-life": 0,
                removed: 0,
                scheduled: 0,
                "no-data": 0,
              },
              byEvent: { deprecated: 0, unsupported: 0, "end-of-life": 0, removed: 0, scheduled: 0 },
              errors: 0,
            },
          },
          null,
          2,
        ) + "\n",
      );
    } else if (format === "markdown") {
      io.stdout.write("No components found to check.\n");
    } else if (format === "openmetrics") {
      const maxAgeArg = values["max-age"] ? Number.parseInt(values["max-age"] as string, 10) : undefined;
      const status = dataStatus({ now: values["as-of"] as string | undefined, maxAgeDays: maxAgeArg });
      io.stdout.write(
        formatCheckAllOpenMetrics(
          [],
          {
            results: [],
            summary: {
              total: 0,
              byStatus: {
                ok: 0,
                deprecated: 0,
                unsupported: 0,
                "end-of-life": 0,
                removed: 0,
                scheduled: 0,
                "no-data": 0,
              },
              byEvent: { deprecated: 0, unsupported: 0, "end-of-life": 0, removed: 0, scheduled: 0 },
              errors: 0,
            },
          },
          { dataStatus: status, asOf: values["as-of"] as string | undefined },
        ),
      );
    } else {
      io.stdout.write("No components found to check.\n");
    }
    return 0;
  }

  const asOf = values["as-of"] as string | undefined;
  const effectiveAsOf = asOf ?? (format === "openmetrics" ? new Date().toISOString().slice(0, 10) : undefined);
  const subjects = items.map((item) => item.purl);
  const lineStates = linesFile === undefined ? undefined : await readLineStates(linesFile, subjects);
  const rawOutcome = checkAll(items, {
    ...(effectiveAsOf !== undefined && { asOf: effectiveAsOf }),
    ...(lineStates && { lineStates }),
  });
  const outcome = filterCheckAllByMinConfidence(rawOutcome, minConfidence);
  const maxAgeArg = values["max-age"] ? Number.parseInt(values["max-age"] as string, 10) : undefined;
  const status = dataStatus({ now: asOf, maxAgeDays: maxAgeArg });

  if (format === "json") {
    // The composite GitHub Action renders its summary from the same evaluation.
    const report = process.env.EBB_ACTION_CONTEXT === "1" ? { ...outcome, items, dataStatus: status } : outcome;
    io.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else if (format === "markdown") {
    io.stdout.write(formatCheckAllMarkdown(items, outcome, { noHint, dataStatus: status, asOf }));
  } else if (format === "openmetrics") {
    io.stdout.write(formatCheckAllOpenMetrics(items, outcome, { dataStatus: status, asOf: effectiveAsOf }));
  } else {
    io.stdout.write(formatCheckAllText(items, outcome, { colors, noHint, dataStatus: status, asOf }));
    if (lineStates) io.stdout.write(formatTimelineView(items, outcome.results));
  }

  // Check whether any status exceeds failOn threshold
  let worstStatus = "ok";
  if (outcome.summary.errors > 0) {
    worstStatus = "error";
  } else if (outcome.summary.byStatus.removed > 0) {
    worstStatus = "removed";
  } else if (outcome.summary.byStatus["end-of-life"] > 0) {
    worstStatus = "end-of-life";
  } else if (outcome.summary.byStatus.unsupported > 0) {
    worstStatus = "unsupported";
  } else if (outcome.summary.byStatus.deprecated > 0) {
    worstStatus = "deprecated";
  } else if (outcome.summary.byStatus.scheduled > 0) {
    worstStatus = "scheduled";
  }

  return shouldFail(worstStatus, failOn) ? 1 : 0;
}
