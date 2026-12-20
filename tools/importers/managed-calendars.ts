import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { isIsoDate } from "../../src/registry.js";
import { decodeEntities, stripHtml } from "./html.js";
import { readRecording, replayContext } from "./recording.js";
import { ImporterError, type ImporterContext } from "./types.js";

export type ManagedVendor = "aws" | "google" | "azure" | "heroku";
export type ManagedRegistry = "kubernetes" | "database";

interface ScheduleTable {
  url: string;
  headers: string[];
  mode:
    | "major"
    | "major-minor"
    | "exact"
    | "vendor-build"
    | "qualification"
    | "compatibility"
    | "kafka"
    | "engine-build"
    | "opensearch"
    | "glue-spark";
  start?: number;
  standard?: number;
  extended?: number;
  qualifiedExtended?: true;
  versionPrefix?: string;
  columns?: number;
  headerRows?: number;
}

export interface Calendar {
  vendor: ManagedVendor;
  product: string;
  registry: ManagedRegistry;
  purl: string;
  boundary?: "end-of-life" | "deprecated";
  scheme?: "intdot";
  tables: ScheduleTable[];
  baseline: { readAt: string; datedRows: number; existingRules: number };
}

export interface ScheduleRow {
  version: string;
  url: string;
  text: string;
  vers?: string;
  start?: string;
  standardText?: string;
  recommended?: true;
  extendedStart?: string | undefined;
  extendedText?: string;
  standard?: string;
  extended?: string;
  reason?: string;
  extendedReason?: string;
}

export interface CalendarResult {
  calendar: Calendar;
  rows: ScheduleRow[];
}

const MONTHS = [
  "january",
  "february",
  "march",
  "april",
  "may",
  "june",
  "july",
  "august",
  "september",
  "october",
  "november",
  "december",
];

export async function readCalendars(): Promise<Calendar[]> {
  const file = resolve("tools/importers/managed/calendars.json");
  return JSON.parse(await readFile(file, "utf8")) as Calendar[];
}

/** Compact recordings contain the actual calendar tables, minus presentation-only markup. */
export async function managedRecordingContext(vendor: ManagedVendor): Promise<ImporterContext> {
  const file = resolve(`tests/importers/recordings/managed-${vendor}.json`);
  const recording = await readRecording(file);
  if (recording.importer !== `managed-${vendor}`) throw new ImporterError(`Unexpected calendar recording in ${file}`);
  return replayContext(recording);
}

function tableText(html: string): string {
  return decodeEntities(stripHtml(html.replace(/<sup\b[^>]*>[^]*?<\/sup\s*>/giu, "")))
    .replace(/\s+/gu, " ")
    .trim();
}

function tablesIn(html: string): string[][][] {
  return [...html.matchAll(/<table\b[^>]*>([^]*?)<\/table\s*>/giu)].map((table) =>
    // HTML permits an implicit row end before the next row or the end of the table.
    table[1]!
      .split(/<tr\b[^>]*>/giu)
      .slice(1)
      .map((row) =>
        [...row.split(/<\/tr\s*>/iu, 1)[0]!.matchAll(/<t[hd]\b[^>]*>([^]*?)<\/t[hd]\s*>/giu)].map((cell) =>
          tableText(cell[1]!),
        ),
      ),
  );
}

export function exactScheduleDay(text: string | undefined): string | undefined {
  if (isIsoDate(text)) return text;
  if (!text) return undefined;
  const monthFirst = /^([a-z]+) (\d{1,2}), (\d{4})$/iu.exec(text);
  const dayFirst = /^(\d{1,2})(?: |-)([a-z]+)(?: |-)(\d{4})$/iu.exec(text);
  const month = monthFirst?.[1] ?? dayFirst?.[2];
  const day = monthFirst?.[2] ?? dayFirst?.[1];
  const year = monthFirst?.[3] ?? dayFirst?.[3];
  if (!month || !day || !year) return undefined;
  const index = MONTHS.findIndex((name) => name === month.toLowerCase() || name.slice(0, 3) === month.toLowerCase());
  if (index === -1) return undefined;
  const iso = `${year}-${String(index + 1).padStart(2, "0")}-${day.padStart(2, "0")}`;
  return isIsoDate(iso) ? iso : undefined;
}

function range(calendar: Calendar, mode: ScheduleTable["mode"], version: string): string | undefined {
  if (mode === "qualification" || mode === "compatibility" || mode === "vendor-build") return undefined;
  const [major, minor, patch] = version.split(".").map(Number);
  if (major === undefined || (mode !== "major" && minor === undefined)) return undefined;
  // Vendors occasionally list a pre-10 PostgreSQL major as two components (for example 9.6).
  const wholeMajor = mode === "major" && minor === undefined;
  if (calendar.scheme === "intdot") {
    if (mode === "exact") return `vers:intdot/${version}`;
    return wholeMajor
      ? `vers:intdot/>=${major}|<${major + 1}`
      : `vers:intdot/>=${major}.${minor}|<${major}.${minor! + 1}`;
  }
  if (mode === "exact") return `vers:semver/${major}.${minor}.${patch ?? 0}`;
  return wholeMajor
    ? `vers:semver/>=${major}.0.0|<${major + 1}.0.0`
    : `vers:semver/>=${major}.${minor}.0|<${major}.${minor! + 1}.0`;
}

function versionIn(value: string, mode: ScheduleTable["mode"]): string | undefined {
  if (mode === "vendor-build") return /^\d+(?:\.\d+){1,2}-rds\.\d+\b/iu.exec(value)?.[0];
  const version = /(?:^|\s)(\d+(?:\.\d+){0,2})(?![\d.])/u.exec(value)?.[1];
  if (!version) return undefined;
  if (mode === "exact" && !version.includes(".")) return undefined; // Named separators in Aurora's table.
  return version;
}

export function monthEnd(text: string | undefined): string | undefined {
  const match = /^([a-z]+) (\d{4})$/iu.exec(text ?? "");
  if (!match) return undefined;
  const month = MONTHS.findIndex(
    (name) => name === match[1]?.toLowerCase() || name.slice(0, 3) === match[1]?.toLowerCase(),
  );
  return month < 0 ? undefined : new Date(Date.UTC(Number(match[2]), month + 1, 0)).toISOString().slice(0, 10);
}

function parseRow(
  calendar: Calendar,
  table: ScheduleTable,
  cells: string[],
  allowMonthEnd = false,
): ScheduleRow | undefined {
  const first = cells[0] ?? "";
  if (table.versionPrefix && !first.startsWith(table.versionPrefix)) return undefined;
  let version = versionIn(first, table.mode);
  let mode = table.mode;
  let interval: string | undefined;
  if (mode === "engine-build") {
    if (!/^\d+\.\d+\.\d+\.\d+$/u.test(first)) return;
    version = first;
    mode = "exact";
  } else if (mode === "kafka") {
    const family = /^(\d+\.\d+)\.x(?: \(Recommended\))?$/u.exec(first);
    if (!family && !/^\d+\.\d+\.\d+(?:\.\d+)?$/u.test(first)) return;
    version = family?.[1] ?? first;
    mode = family ? "major-minor" : "exact";
  } else if (mode === "glue-spark") {
    if (first !== "Spark") return;
    version = /^Glue version (\d+\.\d+) \(Spark /u.exec(cells[1] ?? "")?.[1];
  } else if (mode === "opensearch") {
    const span = /^OpenSearch versions? (\d+)\.(\d+)(?: to \1\.(\d+))?$/u.exec(first);
    if (!span || Number(span[3] ?? span[2]) < Number(span[2])) return;
    version = first.replace(/^OpenSearch versions? /u, "");
    interval = "vers:intdot/>=" + span[1] + "." + span[2] + "|<" + span[1] + "." + (Number(span[3] ?? span[2]) + 1);
  }
  if (!version) return undefined;
  if (cells.length !== (table.columns ?? table.headers.length))
    throw new ImporterError(`${calendar.product} ${version}: unexpected column count at ${table.url}`);
  const parseDay = (text: string | undefined) => exactScheduleDay(text) ?? (allowMonthEnd ? monthEnd(text) : undefined);
  const start = table.start === undefined ? undefined : parseDay(cells[table.start]);
  const standardText = table.standard === undefined ? undefined : cells[table.standard];
  const extendedText = table.extended === undefined ? undefined : cells[table.extended];
  const us = table.mode === "glue-spark" && /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/u.exec(standardText ?? "");
  const standard = parseDay(us ? [us[3], us[1]!.padStart(2, "0"), us[2]!.padStart(2, "0")].join("-") : standardText);
  const extended = parseDay(extendedText);
  // Only the provider's current default, recommended line or terminal active engine build.
  const recommended =
    (calendar.boundary === "deprecated" && first.endsWith(" (default)")) ||
    (calendar.vendor === "heroku" && cells[1] === "Available (Default)") ||
    (table.mode === "engine-build" && cells[5] === "active" && cells[7] === "TBD" && cells[8] === "N/A") ||
    ((table.mode === "kafka" || calendar.purl.startsWith("pkg:generic/aws-mq/")) && / \(recommended\)$/iu.test(first));
  const vers = interval ?? range(calendar, mode, version);
  const reason = /\(\s*preview/iu.test(first)
    ? "Regional or preview row requires its own scope."
    : table.mode === "qualification"
      ? "Published dates have upgrade, edition, licensing or tier qualifications."
      : table.mode === "compatibility"
        ? "Aurora engine and upstream compatibility versions use different identities."
        : table.mode === "vendor-build"
          ? "Vendor build suffix is outside this product's numeric VERS scheme."
          : !standard && !extended
            ? "Vendor publishes no exact calendar day."
            : undefined;
  return {
    version: table.mode === "qualification" ? first : version,
    url: table.url,
    ...(calendar.boundary === "deprecated" && { extendedStart: parseDay(cells[3]) }),
    ...(recommended && { recommended: true }),
    text: cells.join(" | "),
    ...(vers !== undefined && { vers }),
    ...(start !== undefined && { start }),
    ...(standardText !== undefined && { standardText }),
    ...(extendedText !== undefined && { extendedText }),
    ...(standard !== undefined && { standard }),
    ...(extended !== undefined && { extended }),
    ...(reason !== undefined && { reason }),
    ...(table.qualifiedExtended && {
      extendedReason: "Paid tier covers only the vendor's listed eligible minor versions.",
    }),
  };
}

function parseCalendar(
  calendar: Calendar,
  pages: ReadonlyMap<string, string[][][]>,
  monthEndSources: ReadonlySet<string> = new Set(),
): CalendarResult {
  const rows = calendar.tables.flatMap((schedule) => {
    const expected = schedule.headers.join("\u0000");
    const tables = pages.get(schedule.url) ?? [];
    const matches = tables.filter((table) => table[0]?.join("\u0000") === expected);
    const rows = matches.flatMap((table) => {
      if (
        schedule.headerRows === 2 &&
        table[1]?.join("|") !==
          "Available|Auto Upgrade|Available|Auto Upgrade|Available|Auto Upgrade|Available|Auto Upgrade"
      ) {
        throw new ImporterError(`${calendar.product}: release-channel headers changed at ${schedule.url}`);
      }
      return table
        .slice(schedule.headerRows ?? 1)
        .flatMap((cells) => parseRow(calendar, schedule, cells, monthEndSources.has(schedule.url)) ?? []);
    });
    if (rows.length === 0)
      throw new ImporterError(
        `${calendar.product}: expected calendar table or product rows missing at ${schedule.url}`,
      );
    return rows;
  });
  return { calendar, rows };
}

/** Offline replay of an actual vendor response, including Azure's explicit month-end policy. */
export function replayManagedCalendar(calendar: Calendar, sources: ReadonlyMap<string, string>): CalendarResult {
  const policy =
    "Unless an explicit date is provided, the End of Life (EOL) date is the last day of the specified month.";
  const monthEndSources = new Set(
    calendar.purl === "pkg:generic/azure-aks"
      ? [...sources].filter(([, body]) => tableText(body).includes(policy)).map(([url]) => url)
      : [],
  );
  return parseCalendar(calendar, new Map([...sources].map(([url, html]) => [url, tablesIn(html)])), monthEndSources);
}

export async function readManagedSchedules(
  vendor: ManagedVendor,
  context: ImporterContext,
  calendars: readonly Calendar[],
): Promise<CalendarResult[]> {
  const selected = calendars.filter((calendar) => calendar.vendor === vendor);
  const urls = [...new Set(selected.flatMap((calendar) => calendar.tables.map((table) => table.url)))];
  const pages = new Map<string, string[][][]>();
  for (const url of urls) pages.set(url, tablesIn(await context.fetchText(url, { accept: "text/html" })));
  return selected.map((calendar) => parseCalendar(calendar, pages));
}
