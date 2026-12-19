import { isIsoDate, type RegistryV2Rule } from "../../src/registry.js";
import { type AliasEntry, readProducts } from "../purl/purl-aliases-endoflife.js";

export function endoflifeOverlap(
  snapshot: unknown,
  aliases: readonly AliasEntry[],
  rules: readonly Pick<RegistryV2Rule, "purl">[],
) {
  const products = readProducts(snapshot);
  const checkedAt = (snapshot as { checkedAt?: unknown }).checkedAt;
  if (typeof checkedAt !== "string" || !isIsoDate(checkedAt)) {
    throw new Error("The recorded endoflife.date response needs a review date.");
  }
  const eligible = products.filter(({ identifiers }) => identifiers.some(({ type }) => type === "purl"));
  const keys = new Set(rules.map(({ purl }) => purl));
  const mapped = new Set<string>();
  for (const { purl, canonical, endoflife } of aliases) {
    if (endoflife && (keys.has(purl) || (canonical && keys.has(canonical)))) mapped.add(endoflife);
  }
  const mappedCount = eligible.filter(({ name }) => mapped.has(name)).length;
  const unmapped = new Map<string, number>();
  for (const { name, identifiers } of eligible) {
    if (mapped.has(name)) continue;
    const types = new Set(
      identifiers.flatMap(({ type, id }) =>
        type === "purl" ? [/^pkg:([a-z0-9.+-]+)\//iu.exec(id)?.[1]?.toLowerCase() ?? "unknown"] : [],
      ),
    );
    for (const type of types) unmapped.set(type, (unmapped.get(type) ?? 0) + 1);
  }
  return { checkedAt, total: eligible.length, mapped: mappedCount, unmapped: Object.fromEntries([...unmapped].sort()) };
}

export function renderEndoflifeOverlap(report: ReturnType<typeof endoflifeOverlap>): string[] {
  return [
    "## endoflife.date identifier overlap",
    "",
    `Ebb maps **${report.mapped} of ${report.total}** endoflife.date products with a published PURL. The response was recorded on ${report.checkedAt}.`,
    "",
    "Products without a published PURL cannot be mapped. An unmapped product appears once under each PURL type it publishes.",
    "",
    "| PURL type | Unmapped products |",
    "| --- | ---: |",
    ...Object.entries(report.unmapped).map(([type, count]) => `| ${type} | ${count} |`),
    "",
  ];
}
