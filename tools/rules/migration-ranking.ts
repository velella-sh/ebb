// Ranks rules without migration guidance by how widely their package is used.
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { parsePurl } from "../../src/purl.js";
import type { RegistryV2Rule } from "../../src/registry.js";
import { metric } from "../metrics/header.js";
import { loadRegistries } from "../sources/check-sources.js";

const SELECTIONS = "tools/importers/selection";
export const MIGRATION_RANKING = "metrics/migration/ranking.json";

/** Package names per PURL type, most used first. */
export type UsageLists = Record<string, readonly string[]>;

export async function loadUsageLists(root: string): Promise<UsageLists> {
  const read = async (file: string) => JSON.parse(await readFile(join(root, SELECTIONS, file), "utf8"));
  const [npm, pypi, composer, nuget, golang, maven] = await Promise.all(
    ["npm-top", "pypi-top", "packagist-top", "nuget-top", "go-top", "maven-top"].map((name) => read(`${name}.json`)),
  );
  return {
    npm: npm.packages.map((row: { name: string }) => row.name),
    pypi: pypi.names,
    composer: composer.names,
    nuget: nuget.packages.map((row: { id: string }) => row.id),
    golang: golang.modules.map((row: { module: string }) => row.module),
    maven: maven.rows.map((row: [number, string]) => row[1]),
  };
}

// Download counts are not comparable across registries, so rules are ordered by position within their own list.
export function rankRules(rules: readonly RegistryV2Rule[], lists: UsageLists) {
  const positions = new Map(
    Object.entries(lists).map(([type, names]) => {
      const byName = new Map<string, number>();
      names.forEach((name, index) => {
        if (!byName.has(name.toLowerCase())) byName.set(name.toLowerCase(), index + 1);
      });
      return [type, byName];
    }),
  );
  return rules
    .flatMap((rule) => {
      if (rule.migration) return [];
      const { type, namespace, name } = parsePurl(rule.purl);
      const full = namespace ? `${namespace}${type === "maven" ? ":" : "/"}${name}` : name;
      const rank = positions.get(type)?.get(full.toLowerCase());
      return rank ? [{ rank, type, id: rule.id }] : [];
    })
    .sort((a, b) => a.rank - b.rank || a.type.localeCompare(b.type, "en") || (a.id < b.id ? -1 : 1));
}

async function main(args: string[]): Promise<void> {
  const { values } = parseArgs({
    args,
    options: { commit: { type: "string" }, date: { type: "string" }, limit: { type: "string", default: "50" } },
  });
  const limit = Number(values.limit);
  if (!/^[\da-f]{40}$/u.test(values.commit ?? "") || !values.date || !Number.isSafeInteger(limit) || limit < 1)
    throw new Error("Expected --commit COMMIT --date YYYY-MM-DD and optional --limit N.");
  const registries = await loadRegistries("registry");
  const ranked = rankRules(
    registries.flatMap(({ registry }) => registry.rules),
    await loadUsageLists("."),
  );
  await mkdir("metrics/migration", { recursive: true });
  const report = {
    measuredAt: values.date,
    commit: values.commit,
    ranked: ranked.length,
    items: ranked.slice(0, limit),
  };
  await writeFile(MIGRATION_RANKING, JSON.stringify(metric(report), null, 2) + "\n");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
