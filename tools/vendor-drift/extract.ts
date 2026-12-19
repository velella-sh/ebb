import { evaluateJsonPointer } from "../sources/check-sources.js";
import { type EvidenceDate, evidenceDates } from "../sources/source-date.js";
import { pageText } from "./content.js";
import type { Locator, Target } from "./locator.js";

export type Extraction = { target: Target; date: EvidenceDate } | { target: Target; error: string };

interface Cell {
  text: string;
  index: number;
}

function tableRows(html: string): Cell[][][] {
  return [...html.matchAll(/<table\b[^>]*>([^]*?)<\/table\s*>/gi)].map((table) =>
    [...table[1]!.matchAll(/<tr\b[^>]*>([^]*?)(?:<\/tr\s*>|(?=<tr\b))/gi)].map((row) => {
      let index = 0;
      return [...row[1]!.matchAll(/<t([dh])\b([^>]*)>([^]*?)<\/t\1\s*>/gi)].map((cell) => {
        const start = index;
        const colspan = /\bcolspan\s*=\s*["']?(\d{1,2})\b/i.exec(cell[2]!)?.[1];
        index += colspan === undefined ? 1 : Math.max(1, Number(colspan));
        return { text: pageText(cell[3]!), index: start };
      });
    }),
  );
}

const columns = (header: Cell[], name: string) =>
  header.flatMap((cell) => (cell.text.toLowerCase() === name.toLowerCase() ? [cell.index] : []));

function tablesWithColumns(content: string, lineHeader: string, dateHeader: string) {
  return tableRows(content)
    .filter((rows) => rows.length > 1)
    .flatMap(([header, ...rows]) => {
      const line = columns(header!, lineHeader);
      const date = columns(header!, dateHeader);
      return line.length === 1 && date.length === 1 ? [{ rows, line: line[0]!, date: date[0]! }] : [];
    });
}

/** Discover row labels using the same table and column selection as date extraction. */
export function tableLabels(content: string, lineHeader: string, dateHeader: string): string[] {
  return [
    ...new Set(
      tablesWithColumns(content, lineHeader, dateHeader).flatMap(({ rows, line }) =>
        rows.flatMap((row) => row.find((cell) => cell.index === line)?.text ?? []),
      ),
    ),
  ];
}

export function locate(content: string, locator: Locator, policy?: string) {
  let values: (line: string) => { value: unknown; block: string }[];
  try {
    switch (locator.kind) {
      case "json-pointer": {
        const json: unknown = JSON.parse(content);
        values = (line) => {
          const token = line.replaceAll("~", "~0").replaceAll("/", "~1");
          return [{ value: evaluateJsonPointer(json, locator.pointer.replaceAll("{line}", token)), block: "" }];
        };
        break;
      }
      case "html-table": {
        const tables = tablesWithColumns(content, locator.lineHeader, locator.dateHeader);
        if (tables.length === 0)
          throw new Error(`Missing table headers “${locator.lineHeader}” and “${locator.dateHeader}”`);
        values = (line) =>
          tables.flatMap((table) =>
            table.rows
              .filter((row) => row.find((cell) => cell.index === table.line)?.text === line)
              .map((row) => {
                const value = row.find((cell) => cell.index === table.date)?.text;
                return { value, block: `${line} | ${locator.dateHeader}: ${value ?? ""}` };
              }),
          );
        break;
      }
      case "text-near": {
        const text = pageText(content);
        const policyText = locator.policySource ? pageText(policy ?? "") : text;
        if (locator.requiredText && !policyText.includes(locator.requiredText))
          throw new Error("Required vendor policy wording is missing");
        values = (line) => {
          const literal = line.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
          const pattern = new RegExp(
            locator.pattern.replaceAll("{line}", () => literal),
            "giu",
          );
          return [...text.matchAll(pattern)].map((match) => ({ value: match[1] ?? match[0], block: match[0] }));
        };
        break;
      }
    }
  } catch (error) {
    return locator.targets.map((target) => ({ target, error: (error as Error).message }));
  }
  return locator.targets.map((target) => {
    const candidates = values(target.line);
    if (candidates.length !== 1)
      return { target, error: `Expected one matching line for “${target.line}”, found ${candidates.length}` };
    const { block } = candidates[0]!;
    let { value } = candidates[0]!;
    if (typeof value === "string" && locator.kind === "html-table") {
      if (locator.dateFormat === "month-first") {
        value = value.replace(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/, "$2/$1/$3");
      } else if (locator.dateFormat === "iso-range-end") {
        value = /^\d{4}-\d{2}-\d{2}\s+[–-]\s+(\d{4}-\d{2}-\d{2})$/.exec(value)?.[1];
      }
    }
    const dates = typeof value === "string" || typeof value === "number" ? evidenceDates(String(value)) : [];
    return { target, block, dates };
  });
}

export function extract(content: string, locator: Locator, policy?: string): Extraction[] {
  return locate(content, locator, policy).map((match) => {
    const { target } = match;
    if ("error" in match) return { target, error: match.error! };
    return match.dates.length === 1
      ? { target, date: match.dates[0]! }
      : { target, error: `Expected one date for “${target.line}”, found ${match.dates.length}` };
  });
}
