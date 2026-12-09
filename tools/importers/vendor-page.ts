import { readFile } from "node:fs/promises";
import { isIsoDate } from "../../src/registry.js";
import { extract, tableLabels } from "../vendor-drift/extract.js";
import { pageText } from "../vendor-drift/content.js";
import type { Selector } from "../vendor-drift/locator.js";
import { isoDate } from "./canonical.js";
import type { DraftRule, Importer } from "./types.js";
import { vendorLineRule } from "./vendor-lines.js";

type Page = {
  id: string;
  ecosystem: string;
  name: string;
  purl: string;
  rulePrefix: string;
  source: DraftRule["sources"][number];
  selectors: { discovery: string; locator: Extract<Selector, { kind: "text-near" | "html-table" }> }[];
};

export const vendorPages: Page[] = JSON.parse(
  await readFile(new URL("../../../tools/importers/vendor-pages.json", import.meta.url), "utf8"),
);

export function vendorPageDrafts(page: Page, body: string, today: string) {
  const notes: string[] = [];
  const rules: DraftRule[] = [];
  for (const { discovery, locator } of page.selectors) {
    const pattern = new RegExp(discovery, "gu");
    const rows =
      locator.kind === "html-table"
        ? tableLabels(body, locator.lineHeader, locator.dateHeader)
        : [...pageText(body).matchAll(pattern)].map((match) => match[1]!);
    const targets = [...new Set(rows)].flatMap((label) => {
      const line = locator.kind === "html-table" ? [...label.matchAll(pattern)][0]?.slice(1).join(".") : label;
      return line ? [{ ruleId: `${page.rulePrefix}${line}`, line: label, version: line }] : [];
    });
    if (!targets.length) notes.push(`${page.name}: no matching release rows found.`);
    const matchTargets = new Map(targets.map((target) => [target.ruleId, target]));
    for (const match of extract(body, { ...locator, targets })) {
      if ("error" in match) {
        notes.push(`${match.target.ruleId}: ${match.error}`);
        continue;
      }
      if (!isIsoDate(match.date.iso)) {
        notes.push(`${match.target.ruleId}: the source does not give a day-level deadline.`);
        continue;
      }
      rules.push(
        vendorLineRule(
          page.ecosystem,
          page.purl,
          match.target.ruleId,
          page.name,
          matchTargets.get(match.target.ruleId)!.version,
          match.date.iso,
          today,
          page.source,
          "end-of-support",
        ),
      );
    }
  }
  return { rules, notes };
}

export const vendorPageImporters = vendorPages.map(
  (page): Importer => ({
    id: page.id,
    ecosystem: page.ecosystem,
    description: `Lifecycle dates from ${page.source.title}`,
    sources: [page.source],
    async import(context) {
      return vendorPageDrafts(
        page,
        await context.fetchText(page.source.url, { accept: "text/html" }),
        isoDate(context.now),
      );
    },
  }),
);
