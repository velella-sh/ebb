import type { CommandContext } from "../context.js";

export async function runDataStatus({
  values,
  io,
  format,
  colors,
}: Pick<CommandContext, "values" | "io" | "format" | "colors">): Promise<number> {
  const { dataStatus } = await import("../../data-status.js");
  const nowArg = values["as-of"] as string | undefined;
  const maxAgeArg = values["max-age"] ? Number.parseInt(values["max-age"] as string, 10) : undefined;
  const status = dataStatus({ now: nowArg, maxAgeDays: maxAgeArg });

  if (format === "json") {
    io.stdout.write(`${JSON.stringify(status, null, 2)}\n`);
    return status.stale ? 1 : 0;
  }

  if (format === "markdown") {
    const rollbackText = status.hasRollback
      ? status.rollbackVersion
        ? `Yes (\`${status.rollbackVersion}\`)`
        : "Yes"
      : "No";
    const mdLines: string[] = [
      "### Ebb Lifecycle Data Status\n",
      `- **Source:** \`${status.source}\` (\`${status.version}\`)`,
      `- **Origin:** \`${status.origin ?? (status.source === "bundled" ? "package" : "cache")}\``,
      `- **Cache Path:** \`${status.cachePath ?? status.cacheDirectory}\``,
      `- **Rollback Available:** ${rollbackText}`,
      `- **Reviewed Through:** \`${status.reviewedThrough}\``,
      `- **Age:** ${status.ageDays} days`,
      `- **Stale Threshold:** ${status.staleAfterDays} days`,
      `- **Status:** ${status.stale ? "❌ Stale" : "✅ Fresh"}`,
    ];
    if (status.warnings.length > 0) {
      mdLines.push("\n**Warnings:**");
      for (const w of status.warnings) {
        mdLines.push(`- ⚠️ ${w}`);
      }
    }
    io.stdout.write(`${mdLines.join("\n")}\n`);
    return status.stale ? 1 : 0;
  }

  const rollbackDesc = status.hasRollback ? (status.rollbackVersion ? `yes (${status.rollbackVersion})` : "yes") : "no";
  const lines: string[] = [
    `Lifecycle data status:`,
    `  Source:           ${status.source} (${status.version})`,
    `  Origin:           ${status.origin ?? (status.source === "bundled" ? "package" : "cache")}`,
    `  Cache path:       ${status.cachePath ?? status.cacheDirectory}`,
    `  Rollback copy:    ${rollbackDesc}`,
    `  Reviewed through: ${status.reviewedThrough}`,
    `  Data age:         ${status.ageDays} days`,
    `  Freshness limit:  ${status.staleAfterDays} days`,
    `  Status:           ${status.stale ? colors.yellow("stale") : colors.green("fresh")}`,
  ];
  if (status.warnings.length > 0) {
    lines.push(`  Warnings:`);
    for (const w of status.warnings) {
      lines.push(`    - ${colors.yellow(w)}`);
    }
  }
  io.stdout.write(`${lines.join("\n")}\n`);
  return status.stale ? 1 : 0;
}
