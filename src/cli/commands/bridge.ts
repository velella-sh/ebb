import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { ScannerBridgeInput } from "../../bridge/index.js";
import { SEVERITY_LEVELS, shouldFail } from "../severity.js";
import { readStream } from "../stdin.js";
import type { CommandContext } from "../context.js";

export async function runBridge({
  positionals,
  values,
  io,
  format,
  fail,
  inputError,
}: Pick<CommandContext, "positionals" | "values" | "io" | "format" | "fail" | "inputError">): Promise<number> {
  const { formatBridgeMarkdown, mergeBridgeReport, readGrypeReport, readTrivyReport } = await import(
    "../../bridge/index.js"
  );
  const scanner = positionals[1]?.toLowerCase();
  if (!scanner || (scanner !== "trivy" && scanner !== "grype")) {
    return inputError(
      "internal",
      "Expected scanner name: trivy or grype.",
      "Usage: ebb bridge <trivy|grype> <report|-> [--format json|markdown] [--fail-on <level>]",
    );
  }

  const reportArg = positionals[2];
  let content = "";
  if (reportArg === "-" || (!reportArg && !process.stdin.isTTY)) {
    if (!io.stdin) {
      return inputError(
        "package-file-not-found",
        "No stdin stream available.",
        "Pass a readable file or provide input on stdin.",
      );
    }
    content = await readStream(io.stdin);
  } else if (reportArg) {
    try {
      content = readFileSync(resolve(process.cwd(), reportArg), "utf8");
    } catch (err) {
      return inputError(
        "package-file-not-found",
        `Reading file "${reportArg}": ${err instanceof Error ? err.message : String(err)}`,
        "Check the file path, permissions, and contents.",
      );
    }
  } else {
    return inputError(
      "package-file-not-found",
      "Missing report input file or piped data.",
      "Usage: ebb bridge <trivy|grype> <report|->",
    );
  }

  let parsedInput: ScannerBridgeInput;
  try {
    if (scanner === "trivy") {
      parsedInput = readTrivyReport(content);
    } else {
      parsedInput = readGrypeReport(content);
    }
  } catch (err) {
    return fail(err, 2);
  }

  const asOf = values["as-of"] as string | undefined;
  const combined = mergeBridgeReport(parsedInput, { asOf });

  if (format === "json") {
    io.stdout.write(`${JSON.stringify(combined, null, 2)}\n`);
  } else {
    io.stdout.write(formatBridgeMarkdown(combined));
  }

  if (values["fail-on"]) {
    const failThreshold = String(values["fail-on"]);
    let worstStatus = "ok";
    for (const item of combined.lifecycle) {
      const itemStatus = item.status;
      if (
        itemStatus === "removed" ||
        itemStatus === "end-of-life" ||
        itemStatus === "unsupported" ||
        itemStatus === "deprecated" ||
        itemStatus === "scheduled"
      ) {
        const currentWorstRank = SEVERITY_LEVELS[worstStatus] ?? 0;
        const itemRank = SEVERITY_LEVELS[itemStatus] ?? 0;
        if (itemRank > currentWorstRank) {
          worstStatus = itemStatus;
        }
      }
    }
    return shouldFail(worstStatus, failThreshold) ? 1 : 0;
  }

  return 0;
}
