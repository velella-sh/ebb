#!/usr/bin/env node
import { basename, resolve } from "node:path";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { createColors, isColorSupported } from "./cli/format/color.js";
import { EbbError, type EbbErrorCode } from "./errors.js";
import { wantsJson, writeCliError } from "./cli/errors.js";
import { HELP_TEXT } from "./cli/help.js";
import { VERSION } from "./version.js";
import { commandOptions, outputDefaults, type CliIo, type CommandContext } from "./cli/context.js";
import { findCommand, standaloneCommands } from "./cli/contract.js";

export type { CliIo } from "./cli/context.js";
export { extractPurlAndVersion, parseCheckAllInput } from "./cli/input.js";
export { shouldFail } from "./cli/severity.js";

export async function runCli(
  args: string[],
  io: CliIo = { stdout: process.stdout, stderr: process.stderr, stdin: process.stdin },
): Promise<number> {
  const firstArg = args[0];
  if (firstArg !== undefined && Object.hasOwn(standaloneCommands, firstArg)) {
    const command = standaloneCommands[firstArg as keyof typeof standaloneCommands];
    return (await command.load())(args.slice(1), io);
  }

  const json = wantsJson(args);
  const fail = (error: unknown, exit?: 1 | 2, remedy?: string) =>
    writeCliError(io.stderr, error, {
      json,
      ...(exit !== undefined && { exit }),
      ...(remedy !== undefined && { remedy }),
    });
  const inputError = (code: EbbErrorCode, message: string, remedy?: string) => {
    if (!json && remedy?.startsWith("Usage: ebb ")) {
      remedy = `Use "${remedy.slice("Usage: ".length)}".`;
    } else if (!json && code === "invalid-version" && !remedy) {
      remedy =
        "Include the version in the PURL (pkg:npm/request@2.88.2) or pass it separately (pkg:npm/request 2.88.2).";
    }
    return fail(new EbbError(code, message), 2, remedy);
  };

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
  let format: CommandContext["format"] = outputDefaults.format;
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
  const failOn = values["fail-on"] ?? outputDefaults["fail-on"];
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

    const command = findCommand(first);
    if (!command) return inputError("internal", `Unknown command "${first}".`, 'Run "ebb --help" for usage.');
    const exit = await (await command.load())(context);
    // Keep structured input errors parseable as one JSON document on stderr.
    if (command.deprecated && exit !== 2) {
      const { replacement, removeIn } = command.deprecated;
      io.stderr.write(
        `Notice: ebb ${first} is deprecated and will be removed in ${removeIn}. Use ebb ${replacement} instead.\n`,
      );
    }
    return exit;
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
