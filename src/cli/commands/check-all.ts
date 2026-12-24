import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { CheckAllItem } from "../../check-all.js";
import { formatCheckAllText } from "../format/text.js";
import { formatCheckAllMarkdown } from "../format/markdown.js";
import type { SyftCheckItem, SyftDocument } from "../../xeol/index.js";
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
  fail,
  inputError,
}: Pick<
  CommandContext,
  "positionals" | "values" | "io" | "format" | "colors" | "noHint" | "failOn" | "minConfidence" | "fail" | "inputError"
>): Promise<number> {
  const { ciNotice } = await import("../ci-notices.js");
  // pre-commit exports PRE_COMMIT=1 to hook entries.
  if (process.env.PRE_COMMIT === "1") io.stderr.write(ciNotice("pre-commit-hook"));
  if (format === "xeol-json") io.stderr.write(ciNotice("xeol-json"));
  const { checkAll } = await import("../../check-all.js");
  const { dataStatus } = await import("../../data-status.js");
  const { formatCheckAllOpenMetrics } = await import("../format/openmetrics.js");
  const { isSyftDocument, readSyftDocument, mapLookahead, formatXeolJson } = await import("../../xeol/index.js");
  const fileArgs = positionals.slice(1);
  const items: CheckAllItem[] = [];
  const syftItems: SyftCheckItem[] = [];
  let syftDoc: SyftDocument | undefined;

  const processCheckAllContent = (content: string) => {
    const trimmed = content.trim();
    if (trimmed.startsWith("{")) {
      try {
        const parsed = JSON.parse(trimmed) as unknown;
        if (isSyftDocument(parsed)) {
          const res = readSyftDocument(parsed);
          syftDoc = res.document;
          for (const it of res.items) {
            syftItems.push(it);
            items.push({ purl: it.purl, version: it.version });
          }
          return;
        }
      } catch {
        // Ignore parse failure and fall back
      }
    }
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
    if (format === "xeol-json") {
      io.stdout.write(
        formatXeolJson(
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
          syftDoc,
        ),
      );
    } else if (format === "json") {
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

  let asOf = values["as-of"] as string | undefined;
  if (values.lookahead) {
    try {
      const mapped = mapLookahead(values.lookahead as string, asOf);
      if (mapped.asOf) {
        asOf = mapped.asOf;
      }
    } catch (err) {
      return fail(err, 2);
    }
  }
  const effectiveAsOf = asOf ?? (format === "openmetrics" ? new Date().toISOString().slice(0, 10) : undefined);
  const rawOutcome = checkAll(items, effectiveAsOf ? { asOf: effectiveAsOf } : undefined);
  const outcome = filterCheckAllByMinConfidence(rawOutcome, minConfidence);
  const maxAgeArg = values["max-age"] ? Number.parseInt(values["max-age"] as string, 10) : undefined;
  const status = dataStatus({ now: asOf, maxAgeDays: maxAgeArg });

  const effectiveSyftItems: SyftCheckItem[] =
    syftItems.length > 0
      ? syftItems
      : items.map((it, idx) => ({
          id: String(idx),
          purl: it.purl,
          version: it.version,
          artifact: {
            name: it.purl,
            version: it.version,
            type: "unknown",
            purl: it.purl,
          },
        }));

  if (format === "xeol-json") {
    io.stdout.write(formatXeolJson(effectiveSyftItems, outcome, syftDoc));
  } else if (format === "json") {
    // The composite GitHub Action renders its summary from the same evaluation.
    const report = process.env.EBB_ACTION_CONTEXT === "1" ? { ...outcome, items, dataStatus: status } : outcome;
    io.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  } else if (format === "markdown") {
    io.stdout.write(formatCheckAllMarkdown(items, outcome, { noHint, dataStatus: status, asOf }));
  } else if (format === "openmetrics") {
    io.stdout.write(formatCheckAllOpenMetrics(items, outcome, { dataStatus: status, asOf: effectiveAsOf }));
  } else {
    io.stdout.write(formatCheckAllText(items, outcome, { colors, noHint, dataStatus: status, asOf }));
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

  let activeFailOn = failOn;
  if (values["fail-on-eol-found"]) {
    activeFailOn = "end-of-life";
  }

  return shouldFail(worstStatus, activeFailOn) ? 1 : 0;
}
