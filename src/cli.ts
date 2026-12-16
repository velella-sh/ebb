#!/usr/bin/env node
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { createColors, isColorSupported } from "./cli/format/color.js";
import { EbbError, type EbbErrorCode } from "./errors.js";
import { wantsJson, writeCliError } from "./cli/errors.js";
import { HELP_TEXT } from "./cli/help.js";
import { VERSION } from "./version.js";
import { commandOptions, type CliIo, type CommandContext } from "./cli/context.js";

export type { CliIo } from "./cli/context.js";
export { extractPurlAndVersion, parseCheckAllInput } from "./cli/input.js";
export { shouldFail } from "./cli/severity.js";

export async function runCli(
  args: string[],
  io: CliIo = { stdout: process.stdout, stderr: process.stderr, stdin: process.stdin },
): Promise<number> {
  if (args[0] === "validate") {
    const { runValidate } = await import("./validate/cli.js");
    return runValidate(args.slice(1), io);
  }
  if (args[0] === "conformance") {
    const { runConformance } = await import("./conformance/cli.js");
    return runConformance(args.slice(1), io);
  }
  if (args[0] === "sbom") {
    const { runSbom } = await import("./cli/commands/sbom.js");
    return runSbom(args.slice(1), io);
  }

  const json = wantsJson(args);
  const fail = (error: unknown, exit?: 1 | 2, remedy?: string) =>
    writeCliError(io.stderr, error, {
      json,
      ...(exit !== undefined && { exit }),
      ...(remedy !== undefined && { remedy }),
    });
  const inputError = (code: EbbErrorCode, message: string, remedy?: string) =>
    fail(new EbbError(code, message), 2, remedy);

  let parsed: { values: CommandContext["values"]; positionals: string[] };
  try {
    parsed = parseArgs({
      args,
      options: commandOptions,
      allowPositionals: true,
      strict: true,
    });
  } catch (err) {
    return fail(err, 2, 'Run "ebb --help" to see supported arguments.');
  }

  const { values, positionals } = parsed;
  const prevOffline = process.env.EBB_OFFLINE;
  if (values.offline) process.env.EBB_OFFLINE = "1";

  if (values.version) {
    io.stdout.write(`ebb ${VERSION}\n`);
    return 0;
  }

  if (values.help || positionals.length === 0) {
    io.stdout.write(HELP_TEXT);
    return 0;
  }

  const first = positionals[0]!;

  if (first === "help") {
    io.stdout.write(HELP_TEXT);
    return 0;
  }

  if (first === "version") {
    io.stdout.write(`ebb ${VERSION}\n`);
    return 0;
  }

  if (first === "mcp") {
    const { runMcp } = await import("./cli/commands/mcp.js");
    return runMcp({ values, io, fail });
  }

  // Determine output format
  let format: "text" | "markdown" | "json" | "ical" | "openmetrics" | "xeol-json" = "text";
  if (values.json) {
    format = "json";
  } else if (values.format) {
    const f = String(values.format).toLowerCase();
    if (f === "json" || f === "markdown" || f === "text" || f === "ical" || f === "openmetrics" || f === "xeol-json") {
      format = f;
    } else {
      return inputError(
        "internal",
        `Invalid format "${values.format}".`,
        "Select text, markdown, json, ical, openmetrics, or xeol-json.",
      );
    }
  }

  const enableColor = isColorSupported({
    color: Boolean(values.color),
    noColor: Boolean(values["no-color"]),
  });
  const colors = createColors(enableColor);
  const noHint = Boolean(values["no-hint"]);
  const failOn = typeof values["fail-on"] === "string" ? values["fail-on"] : "deprecated";
  const minConfidence = values["min-confidence"] as string | undefined;
  if (minConfidence !== undefined) {
    const validLevels = ["tentative", "likely", "confirmed"];
    if (!validLevels.includes(minConfidence.toLowerCase())) {
      return inputError(
        "internal",
        `Invalid min-confidence "${minConfidence}".`,
        "Select tentative, likely, or confirmed.",
      );
    }
  }

  let warnedStale = false;
  const emitStaleWarningIfNeeded = async () => {
    if (warnedStale || values.quiet) return;
    try {
      const { dataStatus } = await import("./data-status.js");
      const status = dataStatus();
      if (status.stale) {
        warnedStale = true;
        io.stderr.write(
          `Warning: Data is ${status.ageDays} days old (exceeds ${status.staleAfterDays}d freshness threshold). Run 'ebb update' to refresh.\n`,
        );
      }
    } catch {
      // Ignore
    }
  };

  try {
    if (
      [
        "check",
        "as-of",
        "check-all",
        "replacement",
        "versions",
        "rules",
        "upcoming",
        "forecast",
        "recent",
        "stale",
        "sources",
        "diff",
      ].includes(first) ||
      first.toLowerCase().startsWith("pkg:") ||
      first.includes("/")
    ) {
      await emitStaleWarningIfNeeded();
    }

    const context: CommandContext = {
      first,
      positionals,
      values,
      io,
      json,
      format,
      enableColor,
      colors,
      noHint,
      failOn,
      minConfidence,
      fail,
      inputError,
    };

    if (first === "check" || first.toLowerCase().startsWith("pkg:") || first.includes("/")) {
      const { runCheck } = await import("./cli/commands/check.js");
      return await runCheck(context);
    }

    if (first === "as-of") {
      const { runAsOf } = await import("./cli/commands/as-of.js");
      return await runAsOf(context);
    }

    if (first === "check-all") {
      const { runCheckAll } = await import("./cli/commands/check-all.js");
      return await runCheckAll(context);
    }

    if (first === "bridge") {
      const { runBridge } = await import("./cli/commands/bridge.js");
      return await runBridge(context);
    }

    if (first === "replacement" || first === "replace") {
      const { runReplacement } = await import("./cli/commands/replacement.js");
      return await runReplacement(context);
    }

    if (first === "versions") {
      const { runVersions } = await import("./cli/commands/versions.js");
      return await runVersions(context);
    }

    if (first === "rules") {
      const { runRules } = await import("./cli/commands/rules.js");
      return await runRules(context);
    }

    if (first === "upcoming") {
      const { runUpcoming } = await import("./cli/commands/upcoming.js");
      return await runUpcoming(context);
    }

    if (first === "forecast") {
      const { runForecast } = await import("./cli/commands/forecast.js");
      return await runForecast(context);
    }

    if (first === "recent") {
      const { runRecent } = await import("./cli/commands/recent.js");
      return await runRecent(context);
    }

    if (first === "stale") {
      const { runStale } = await import("./cli/commands/stale.js");
      return await runStale(context);
    }

    if (first === "sources" || first === "sources-of") {
      const { runSources } = await import("./cli/commands/sources.js");
      return await runSources(context);
    }

    if (first === "verify") {
      const { runVerify } = await import("./cli/commands/verify.js");
      return await runVerify(context);
    }

    if (first === "update") {
      const { runUpdate } = await import("./cli/commands/update.js");
      return await runUpdate(context);
    }

    if (first === "diff") {
      const { runDiff } = await import("./cli/commands/diff.js");
      return await runDiff(context);
    }

    if (first === "data-status" || first === "status" || first === "freshness") {
      const { runDataStatus } = await import("./cli/commands/data-status.js");
      return await runDataStatus(context);
    }

    if (first === "cache") {
      const { runCache } = await import("./cli/cache.js");
      const sub = positionals[1];
      return runCache({ subcommand: sub, format }, io);
    }

    if (first === "release-log") {
      const { runReleaseLog } = await import("./cli/release-log.js");
      return runReleaseLog({ format }, io);
    }

    return inputError("internal", `Unknown command "${first}".`, 'Run "ebb --help" for usage.');
  } catch (err) {
    return fail(err, 2);
  } finally {
    if (values.offline) {
      if (prevOffline === undefined) delete process.env.EBB_OFFLINE;
      else process.env.EBB_OFFLINE = prevOffline;
    }
  }
}

/** Start the CLI with process IO and preserve the exit code for npm's bin wrapper. */
export async function startCli(args: string[]): Promise<void> {
  try {
    process.exitCode = await runCli(args);
  } catch (error) {
    process.exitCode = writeCliError(process.stderr, error, { json: wantsJson(args), exit: 2 });
  }
}

if (
  process.argv[1] &&
  (basename(process.argv[1]) === "cli.js" || pathToFileURL(resolve(process.argv[1])).href === import.meta.url)
) {
  await startCli(process.argv.slice(2));
}
