import { extractPurlAndVersion } from "../input.js";
import type { CommandContext } from "../context.js";
import type { LifecycleConsequencesDocument } from "../../timeline.js";

function boundary(milestone: LifecycleConsequencesDocument["milestones"][number]): string {
  if (milestone.range) return `${milestone.range.from}..${milestone.range.to}`;
  return milestone.date ?? "unknown";
}

function formatTimelineText(doc: LifecycleConsequencesDocument): string {
  const lines = [
    `Lifecycle consequences for ${doc.query.purl}@${doc.query.version} as of ${doc.query.asOf}`,
    "",
    "Milestones:",
  ];
  if (doc.milestones.length === 0) lines.push("  (none)");
  for (const milestone of doc.milestones) {
    lines.push(
      `  ${boundary(milestone)}  ${milestone.event}  ${milestone.operation}/${milestone.scope}  [${milestone.projection}]  ${milestone.id}  ${milestone.source.url} (${milestone.source.pointer})`,
    );
  }
  lines.push("", "Operations:");
  if (doc.operations.length === 0) lines.push("  (none)");
  for (const operation of doc.operations) {
    lines.push(`  ${operation.operation}/${operation.scope}: ${operation.status} — ${operation.reason}`);
  }
  return `${lines.join("\n")}\n`;
}

function formatTimelineMarkdown(doc: LifecycleConsequencesDocument): string {
  const lines = [
    `## Lifecycle consequences for \`${doc.query.purl}@${doc.query.version}\``,
    "",
    `As of ${doc.query.asOf}.`,
    "",
    "| Date | Event | Operation | Scope | Projection | Source |",
    "| --- | --- | --- | --- | --- | --- |",
  ];
  if (doc.milestones.length === 0) lines.push("| — | — | — | — | — | — |");
  for (const milestone of doc.milestones) {
    lines.push(
      `| ${boundary(milestone)} | \`${milestone.event}\` | \`${milestone.operation}\` | \`${milestone.scope}\` | \`${milestone.projection}\` | [${milestone.source.title}](${milestone.source.url}) \`${milestone.source.pointer}\` |`,
    );
  }
  lines.push("", "| Operation | Scope | Status | Reason |", "| --- | --- | --- | --- |");
  if (doc.operations.length === 0) lines.push("| — | — | — | — |");
  for (const operation of doc.operations) {
    lines.push(
      `| \`${operation.operation}\` | \`${operation.scope}\` | \`${operation.status}\` | ${operation.reason} |`,
    );
  }
  return `${lines.join("\n")}\n`;
}

export async function runTimeline({
  first,
  positionals,
  values,
  io,
  format,
  inputError,
}: Pick<CommandContext, "first" | "positionals" | "values" | "io" | "format" | "inputError">): Promise<number> {
  const { timeline } = await import("../../timeline.js");
  const isTimelineSubcommand = first === "timeline";
  const purlArg = isTimelineSubcommand ? positionals[1] : first;
  const versionArg = isTimelineSubcommand ? positionals[2] : positionals[1];

  if (!purlArg) {
    return inputError("invalid-purl", "Missing package argument.", "Usage: ebb timeline <purl> [version]");
  }

  const { purl, version } = extractPurlAndVersion(purlArg, versionArg);
  const asOf = values["as-of"] as string | undefined;
  const doc = timeline(purl, version, asOf ? { asOf } : undefined);

  if (format === "json") {
    io.stdout.write(`${JSON.stringify(doc, null, 2)}\n`);
  } else if (format === "markdown") {
    io.stdout.write(formatTimelineMarkdown(doc));
  } else {
    io.stdout.write(formatTimelineText(doc));
  }
  return 0;
}
