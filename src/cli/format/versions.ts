import type { EolPrediction } from "../../predict.js";
import type { Colors } from "./color.js";
import type { SupportedVersionsResult } from "../../pick-version.js";
import type { ProductReleaseHistory } from "../../release-history.js";

type VersionsOutput = SupportedVersionsResult & ProductReleaseHistory;

function predictionLabel({ line, predictedEnd, confidence }: EolPrediction): string {
  const month = new Date(predictedEnd.date + "T00:00:00Z").toLocaleDateString("en", {
    timeZone: "UTC",
    month: "short",
    year: "numeric",
  });
  return `${line} predicted ${month} (${predictedEnd.low} to ${predictedEnd.high}, ${confidence} confidence)`;
}

/** Terminal output with a label for the recommendation and optional dimmed predictions. */
export function formatVersionsText(
  result: VersionsOutput,
  predicted: readonly EolPrediction[] = [],
  colors?: Colors,
): string {
  const lines: string[] = [];
  const name = result.purl ?? "unknown";
  lines.push(`${name} as of ${result.asOf}`);
  lines.push(`Complete coverage: ${result.complete ? "yes" : "no"}`);
  if (result.lines.length === 0) {
    lines.push("No release lines.");
  } else {
    const width = result.lines.reduce((max, line) => Math.max(max, line.id.length), 4);
    const row = (id: string, status: string, end: string, rule: string) =>
      `${id.padEnd(width)}  ${status.padEnd(8)}  ${end.padEnd(10)}  ${rule}`;
    lines.push("", row("Line", "Status", "End date", "Rule"));
    for (const line of result.lines) {
      const end = line.endDate ?? "no date";
      const mark = result.recommendation?.lineId === line.id ? " recommended" : "";
      lines.push(row(line.id, line.status, end, line.ruleId + mark));
    }
  }
  lines.push("", result.reason);
  for (const prediction of predicted) {
    const label = predictionLabel(prediction);
    lines.push(colors?.dim(label) ?? label);
  }
  for (const note of result.notes) lines.push(note);
  if (result.history?.lines.length) {
    lines.push("", "Published release history", "Line  First  Latest");
    for (const line of result.history.lines) {
      lines.push(`${line.id}  ${line.first}  ${line.latest ?? "unknown"}`);
    }
  }
  if (result.history?.gap) lines.push(result.history.gap);
  if (result.versionCommand) lines.push(`Installed version: ${result.versionCommand}`);
  return `${lines.join("\n")}\n`;
}

/** A Markdown table. The recommended line is labelled in its own column. */
export function formatVersionsMarkdown(result: VersionsOutput, predicted: readonly EolPrediction[] = []): string {
  const name = result.purl ?? "unknown";
  const parts: string[] = [`### ${name}`, "", `As of ${result.asOf}. Complete: ${result.complete ? "yes" : "no"}.`, ""];
  if (result.lines.length === 0) {
    parts.push("No release lines.");
  } else {
    parts.push("| Line | Status | End | Rule | |");
    parts.push("| --- | --- | --- | --- | --- |");
    for (const line of result.lines) {
      const mark = result.recommendation?.lineId === line.id ? "recommended" : "";
      parts.push(`| ${line.id} | ${line.status} | ${line.endDate ?? ""} | ${line.ruleId} | ${mark} |`);
    }
  }
  parts.push("");
  parts.push(result.reason);
  for (const prediction of predicted) parts.push(`- ${predictionLabel(prediction)}`);
  for (const note of result.notes) parts.push(`- ${note}`);
  if (result.history?.lines.length) {
    parts.push("", "#### Published release history", "", "| Line | First | Latest |", "| --- | --- | --- |");
    for (const line of result.history.lines) {
      parts.push(`| ${line.id} | ${line.first} | ${line.latest ?? ""} |`);
    }
  }
  if (result.history?.gap) parts.push("", result.history.gap);
  if (result.versionCommand) parts.push("", `Installed version: \`${result.versionCommand}\``);
  parts.push("");
  return parts.join("\n");
}
