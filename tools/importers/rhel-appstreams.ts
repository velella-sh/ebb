import { createHash } from "node:crypto";
import { readFile, writeFile } from "node:fs/promises";
import { parseArgs } from "node:util";
import { pathToFileURL } from "node:url";
import { metric } from "../metrics/header.js";
import { isIsoDate, type RegistryV2 } from "../../src/registry.js";
import { parseVersLenient, versContains } from "../../src/vers.js";
import {
  normalizeSupportContext,
  resolveSupportContext,
  type SupportContextClaim,
  type SupportContextSource,
} from "../../src/support-context.js";
import { isoDate } from "./canonical.js";
import { scanCheckpoint } from "./kit/checkpoint.js";
import { liveContext } from "./kit/http.js";
import { recordingContext, replayContext, writeRecording, type Recording } from "./recording.js";
import { runImporter } from "./run.js";
import { ImporterError, type Importer } from "./types.js";
import { vendorTables, type VendorTableCell } from "./vendor-page.js";
import {
  RHEL_APPSTREAMS_SELECTION_PATH,
  rhelAppstreamsSelectionDigest,
  rhelAppstreamsSources,
  readRhelAppstreamsSelection,
  serializeRhelAppstreamsSelection,
  type RhelAppstreamsAliasSource,
  type RhelAppstreamsKind,
  type RhelAppstreamsSelection,
  type RhelAppstreamsSelectionEntry,
} from "./selection/rhel-appstreams.js";

export const RHEL_APPSTREAMS_BASELINE_PATH = "tests/importers/recordings/rhel-appstreams/baseline.json";
export const RHEL_APPSTREAMS_RECORDING_PATH = "tests/importers/recordings/rhel-appstreams/recording.json";
export const RHEL_APPSTREAMS_SNAPSHOTS_PATH = "tests/importers/recordings/rhel-appstreams/snapshots.json";

const SHA256 = /^[a-f0-9]{64}$/u;
const MONTHS: Record<string, string> = {
  jan: "01",
  feb: "02",
  mar: "03",
  apr: "04",
  may: "05",
  jun: "06",
  jul: "07",
  aug: "08",
  sep: "09",
  oct: "10",
  nov: "11",
  dec: "12",
};
const MONTH_NAMES = [
  "January",
  "February",
  "March",
  "April",
  "May",
  "June",
  "July",
  "August",
  "September",
  "October",
  "November",
  "December",
];
const DEPENDENT_NOTE =
  "Dependent Application Streams are only supported as used by the depending Application Streams and not standalone.";

export interface RhelAppstreamRow {
  osMajor: string;
  kind: RhelAppstreamsKind;
  module: string;
  label: string;
  stream: string | null;
  releaseMonth: string | null;
  deadlineMonth: string | null;
  notes: string[];
  pointer: string;
}

export interface RhelAppstreamsPageParse {
  complete: boolean;
  rows: RhelAppstreamRow[];
  notes: string[];
}

export interface RhelPlatform {
  osMajor: string;
  ga: string;
  maintenanceEnd: string;
}

function monthFromText(text: string): string | undefined {
  const match = /\b([A-Za-z]{3})[A-Za-z]*\s+(\d{4})\b/u.exec(text);
  return match ? `${match[2]}-${MONTHS[match[1]!.toLowerCase()]}` : undefined;
}

function parseMonth(cell: VendorTableCell | undefined): { month?: string; note?: string } {
  if (!cell) return {};
  const visible = monthFromText(cell.text);
  const order = cell.dataOrder && /^\d{4}-\d{2}$/u.test(cell.dataOrder) ? cell.dataOrder : undefined;
  if (order && visible && order !== visible)
    return { month: order, note: `Cell text "${cell.text}" differs from data-order ${order}.` };
  const month = order ?? visible;
  return month ? { month } : {};
}

export function monthEnd(month: string): string {
  const match = /^(\d{4})-(\d{2})$/u.exec(month);
  if (!match) throw new Error(`Invalid month: ${month}`);
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  const day = new Date(Date.UTC(year, monthNumber, 0)).getUTCDate();
  return `${match[1]}-${match[2]}-${String(day).padStart(2, "0")}`;
}

function nextDay(date: string): string {
  const value = new Date(`${date}T00:00:00Z`);
  value.setUTCDate(value.getUTCDate() + 1);
  return value.toISOString().slice(0, 10);
}

function monthLabel(month: string): string {
  const match = /^(\d{4})-(\d{2})$/u.exec(month);
  if (!match) throw new Error(`Invalid month: ${month}`);
  return `${MONTH_NAMES[Number(match[2]) - 1]} ${match[1]}`;
}

function normalizeModule(value: string): string {
  return value.trim().toLowerCase();
}

function splitLabel(label: string): { module: string; stream: string | null } {
  const match = /^(.*?)\s+(\d+(?:\.\d+)*)$/u.exec(label.trim());
  if (!match || !match[1]!.trim()) return { module: normalizeModule(label), stream: null };
  return { module: normalizeModule(match[1]!), stream: match[2]! };
}

function tableMajor(headings: readonly string[]): string | undefined {
  for (const heading of headings) {
    const match = /\bRHEL\s+(\d+)\b|\bRed Hat Enterprise Linux\s+(\d+)\b/u.exec(heading);
    if (match) return match[1] ?? match[2];
  }
  return undefined;
}

function tableKind(headings: readonly string[], header: readonly string[]): RhelAppstreamsKind | undefined {
  const heading = headings.join(" ").toLowerCase();
  if (heading.includes("dependent")) return "dependent";
  if (heading.includes("full life")) return "full-life";
  if (heading.includes("rolling")) return "rolling";
  const first = (header[0] ?? "").toLowerCase();
  if (first === "rolling application stream") return "rolling";
  if (first === "application stream" && header.length === 1) return "dependent";
  if (first === "application stream" && header.some((cell) => cell.toLowerCase() === "retirement date"))
    return "short-lived";
  if (first === "application stream" && header.some((cell) => cell.toLowerCase() === "release")) return "full-life";
  return undefined;
}

function rowPointer(tableIndex: number, rowIndex: number): string {
  return `/tables/${tableIndex}/rows/${rowIndex}`;
}

/** Parse the RHEL Application Streams page into rows keyed by RHEL major, table kind, module and stream. */
export function parseRhelAppstreamsPage(html: string): RhelAppstreamsPageParse {
  const tables = vendorTables(html);
  const rows: RhelAppstreamRow[] = [];
  const notes: string[] = [];
  let parsedTables = 0;
  let malformed = false;
  const majors = new Set<string>();
  const kinds = new Set<RhelAppstreamsKind>();
  for (const [tableIndex, table] of tables.entries()) {
    const [headerRow, ...dataRows] = table.rows;
    if (!headerRow || headerRow.length === 0) continue;
    const header = headerRow.map(({ text }) => text);
    const osMajor = tableMajor(table.headings) ?? tableMajor(table.rows.flat().map(({ text }) => text));
    const kind = tableKind(table.headings, header);
    if (!osMajor) {
      notes.push(`Table ${tableIndex}: could not identify the RHEL major from headings.`);
      continue;
    }
    if (!kind) {
      notes.push(`Table ${tableIndex}: unrecognized header ${header.join(" | ")}.`);
      continue;
    }
    const expectedColumns = kind === "dependent" ? 1 : kind === "full-life" ? 3 : kind === "rolling" ? 4 : 4;
    if (header.length !== expectedColumns) {
      malformed = true;
      notes.push(`Table ${tableIndex}: expected ${expectedColumns} columns for ${kind}, found ${header.length}.`);
      continue;
    }
    parsedTables++;
    majors.add(osMajor);
    kinds.add(kind);
    const tableRows: RhelAppstreamRow[] = [];
    const tableNotes: string[] = [];
    for (const [rowIndex, cells] of dataRows.entries()) {
      if (cells.every((cell) => !cell.text)) continue;
      if (cells.length === 1 && kind !== "dependent") {
        tableNotes.push(cells[0]!.text);
        continue;
      }
      if (cells.length !== expectedColumns) {
        malformed = true;
        notes.push(`Table ${tableIndex} row ${rowIndex}: expected ${expectedColumns} cells, found ${cells.length}.`);
        continue;
      }
      const pointer = rowPointer(tableIndex, rowIndex + 1);
      const rowNotes: string[] = [];
      if (kind === "dependent") {
        const label = cells[0]!.text;
        const { module, stream } = splitLabel(label);
        tableRows.push({
          osMajor,
          kind,
          module,
          label,
          stream,
          releaseMonth: null,
          deadlineMonth: null,
          notes: [DEPENDENT_NOTE],
          pointer,
        });
        continue;
      }
      if (kind === "rolling") {
        const module = normalizeModule(cells[0]!.text);
        const release = parseMonth(cells[1]);
        if (release.note) rowNotes.push(release.note);
        const stream = cells[2]!.text;
        tableRows.push({
          osMajor,
          kind,
          module,
          label: cells[0]!.text,
          stream: stream || null,
          releaseMonth: release.month ?? null,
          deadlineMonth: null,
          notes: rowNotes,
          pointer,
        });
        continue;
      }
      const label = cells[0]!.text;
      const { module, stream } = splitLabel(label);
      const release = parseMonth(cells[1]);
      if (release.note) rowNotes.push(release.note);
      let deadlineMonth: string | null = null;
      if (kind === "short-lived") {
        const deadline = parseMonth(cells[2]);
        if (deadline.note) rowNotes.push(deadline.note);
        deadlineMonth = deadline.month ?? null;
      }
      tableRows.push({
        osMajor,
        kind,
        module,
        label,
        stream,
        releaseMonth: release.month ?? null,
        deadlineMonth,
        notes: rowNotes,
        pointer,
      });
    }
    for (const row of tableRows) row.notes.push(...tableNotes);
    rows.push(...tableRows);
  }
  const complete =
    !malformed &&
    parsedTables === 10 &&
    [...["8", "9", "10"]].every((major) => majors.has(major)) &&
    ["short-lived", "full-life", "rolling", "dependent"].every((kind) => kinds.has(kind as RhelAppstreamsKind));
  if (!complete)
    notes.push("The Application Streams page is incomplete: expected RHEL 8, 9 and 10 tables for every stream kind.");
  return { complete, rows, notes };
}

/** Parse the retired rolling streams page. */
export function parseRetiredRollingPage(html: string): RhelAppstreamsPageParse {
  const tables = vendorTables(html);
  const rows: RhelAppstreamRow[] = [];
  const notes: string[] = [];
  let parsedTables = 0;
  let malformed = false;
  const majors = new Set<string>();
  for (const [tableIndex, table] of tables.entries()) {
    const [headerRow, ...dataRows] = table.rows;
    if (!headerRow) continue;
    const header = headerRow.map(({ text }) => text);
    const osMajor = tableMajor(table.headings);
    if (!osMajor) {
      notes.push(`Retired rolling table ${tableIndex}: could not identify the RHEL major from headings.`);
      continue;
    }
    if (
      header.length !== 4 ||
      header[0] !== "Rolling Application Stream" ||
      header[3] !== "Maintenance Support Ended"
    ) {
      malformed = true;
      notes.push(`Retired rolling table ${tableIndex}: unrecognized header ${header.join(" | ")}.`);
      continue;
    }
    parsedTables++;
    majors.add(osMajor);
    const tableRows: RhelAppstreamRow[] = [];
    const tableNotes: string[] = [];
    for (const [rowIndex, cells] of dataRows.entries()) {
      if (cells.every((cell) => !cell.text)) continue;
      if (cells.length === 1) {
        tableNotes.push(cells[0]!.text);
        continue;
      }
      if (cells.length !== 4) {
        malformed = true;
        notes.push(`Retired rolling table ${tableIndex} row ${rowIndex}: expected 4 cells, found ${cells.length}.`);
        continue;
      }
      const rowNotes: string[] = [];
      const release = parseMonth(cells[2]);
      if (release.note) rowNotes.push(release.note);
      const ended = parseMonth(cells[3]);
      if (ended.note) rowNotes.push(ended.note);
      tableRows.push({
        osMajor,
        kind: "retired-rolling",
        module: normalizeModule(cells[0]!.text),
        label: cells[0]!.text,
        stream: cells[1]!.text || null,
        releaseMonth: release.month ?? null,
        deadlineMonth: ended.month ?? null,
        notes: rowNotes,
        pointer: rowPointer(tableIndex, rowIndex + 1),
      });
    }
    for (const row of tableRows) row.notes.push(...tableNotes);
    rows.push(...tableRows);
  }
  const complete = !malformed && parsedTables >= 2 && majors.has("8") && majors.has("9");
  if (!complete)
    notes.push("The retired rolling streams page is incomplete: expected RHEL 8 and RHEL 9 retired rolling tables.");
  return { complete, rows, notes };
}

/** Parse RHEL platform general availability and maintenance support end dates. */
export function parseRhelPlatforms(body: string): RhelPlatform[] {
  let feed: {
    data?: { name?: string; versions?: { name?: string; phases?: { name?: string; date?: string }[] }[] }[];
  };
  try {
    feed = JSON.parse(body) as typeof feed;
  } catch {
    throw new ImporterError("The RHEL life cycle response is not valid JSON.");
  }
  const product = feed.data?.find((entry) => entry.name === "Red Hat Enterprise Linux");
  if (!product?.versions) throw new ImporterError("Missing Red Hat Enterprise Linux versions.");
  const platforms = product.versions.flatMap((version) => {
    if (!/^\d+$/u.test(version.name ?? "")) return [];
    const phase = (name: string) => version.phases?.find((entry) => entry.name === name)?.date?.slice(0, 10);
    const ga = phase("General availability");
    const maintenanceEnd = phase("Maintenance support");
    return isIsoDate(ga) && isIsoDate(maintenanceEnd) ? [{ osMajor: version.name!, ga, maintenanceEnd }] : [];
  });
  platforms.sort((left, right) => Number(left.osMajor) - Number(right.osMajor));
  if (!["8", "9", "10"].every((major) => platforms.some(({ osMajor }) => osMajor === major)))
    throw new ImporterError(
      "The RHEL life cycle response is incomplete: expected maintenance support dates for 8, 9 and 10.",
    );
  return platforms;
}

function streamVers(stream: string): string {
  if (!/^\d+(?:\.\d+)*$/u.test(stream)) throw new Error(`Invalid RHEL Application Stream: ${stream}`);
  const parts = stream.split(".").map(Number);
  parts[parts.length - 1] = parts[parts.length - 1]! + 1;
  return `vers:rpm/>=${stream}|<${parts.join(".")}`;
}

export interface RhelDerivedRecord {
  key: string;
  entry: RhelAppstreamsSelectionEntry;
  row?: RhelAppstreamRow;
  state: "verified" | "unresolved";
  unresolvedReason?: string;
  deadline?: string;
  deadlineSource?: "stream-table" | "inherited-platform" | "retired-rolling-table";
  inheritance?: "none" | "full-life" | "rolling";
  claims: SupportContextClaim[];
}

export interface RhelDerivation {
  claims: SupportContextClaim[];
  entries: RhelDerivedRecord[];
  notes: string[];
}

function sameEntryRow(entry: RhelAppstreamsSelectionEntry, row: RhelAppstreamRow): boolean {
  return row.osMajor === entry.osMajor && row.module === entry.module.toLowerCase() && row.stream === entry.stream;
}

function uniqueSources(sources: readonly SupportContextSource[]): SupportContextSource[] {
  return [...new Map(sources.map((source) => [`${source.title}\u0000${source.url}`, source])).values()];
}

/** Derive scoped distribution claims from recorded lifecycle rows, keeping uncertain records out. */
export function deriveRhelAppstreamsClaims(
  selection: RhelAppstreamsSelection,
  input: {
    appstreams: RhelAppstreamsPageParse;
    retired: RhelAppstreamsPageParse;
    platforms: readonly RhelPlatform[];
  },
  observedAt: string,
): RhelDerivation {
  const claims: SupportContextClaim[] = [];
  const entries: RhelDerivedRecord[] = [];
  const notes: string[] = [];
  const allRows = [...input.appstreams.rows, ...input.retired.rows];
  const platformByMajor = new Map(input.platforms.map((platform) => [platform.osMajor, platform]));
  for (const entry of selection.entries) {
    const row = allRows.find((candidate) => sameEntryRow(entry, candidate));
    if (!row) {
      const reason = "Stream is not present in the recorded Red Hat lifecycle tables.";
      entries.push({ key: entry.key, entry, state: "unresolved", unresolvedReason: reason, claims: [] });
      notes.push(`${entry.key}: ${reason}`);
      continue;
    }
    if (entry.unresolvedReason || row.kind === "dependent" || !entry.purl) {
      const reason = entry.unresolvedReason ?? DEPENDENT_NOTE;
      entries.push({
        key: entry.key,
        entry,
        row,
        state: "unresolved",
        unresolvedReason: reason,
        claims: [],
      });
      notes.push(`${entry.key}: ${reason}`);
      continue;
    }
    const platform = platformByMajor.get(entry.osMajor);
    let deadline: string;
    let deadlineSource: RhelDerivedRecord["deadlineSource"];
    let inheritance: RhelDerivedRecord["inheritance"];
    if (row.kind === "full-life" || row.kind === "rolling") {
      if (!platform) {
        const reason = `The RHEL ${entry.osMajor} life cycle response has no maintenance support end date.`;
        entries.push({ key: entry.key, entry, row, state: "unresolved", unresolvedReason: reason, claims: [] });
        notes.push(`${entry.key}: ${reason}`);
        continue;
      }
      deadline = platform.maintenanceEnd;
      deadlineSource = "inherited-platform";
      inheritance = row.kind === "full-life" ? "full-life" : "rolling";
    } else {
      if (!row.deadlineMonth) {
        const reason = "The source row has no retirement month.";
        entries.push({ key: entry.key, entry, row, state: "unresolved", unresolvedReason: reason, claims: [] });
        notes.push(`${entry.key}: ${reason}`);
        continue;
      }
      deadline = monthEnd(row.deadlineMonth);
      deadlineSource = row.kind === "short-lived" ? "stream-table" : "retired-rolling-table";
      inheritance = "none";
    }
    const effectiveFrom =
      row.kind === "rolling" ? platform!.ga : row.releaseMonth ? monthEnd(row.releaseMonth) : platform?.ga;
    if (!effectiveFrom) {
      const reason = "The source row has no release date.";
      entries.push({ key: entry.key, entry, row, state: "unresolved", unresolvedReason: reason, claims: [] });
      notes.push(`${entry.key}: ${reason}`);
      continue;
    }
    const baseSources: SupportContextSource[] = [
      {
        title:
          row.kind === "retired-rolling"
            ? rhelAppstreamsSources.retiredRolling.title
            : rhelAppstreamsSources.appstreams.title,
        url:
          row.kind === "retired-rolling"
            ? rhelAppstreamsSources.retiredRolling.url
            : rhelAppstreamsSources.appstreams.url,
        accessedAt: observedAt,
      },
      ...(inheritance === "full-life" || inheritance === "rolling"
        ? [{ ...rhelAppstreamsSources.lifecycle, accessedAt: observedAt }]
        : []),
      ...(entry.aliasSource
        ? [
            {
              title: entry.aliasSource.title,
              url: entry.aliasSource.url,
              accessedAt: entry.aliasSource.accessedAt,
            },
          ]
        : []),
    ];
    const sources = uniqueSources(baseSources);
    const scope = { distribution: "redhat", release: entry.osMajor, stream: entry.stream };
    const vers = streamVers(entry.stream);
    const label = `${entry.module === ".net" ? ".NET" : entry.module} ${entry.stream}`;
    const monthText =
      row.deadlineMonth !== undefined && row.deadlineMonth !== null
        ? `${monthLabel(row.deadlineMonth)} (${deadline}; month-level dates use the last day of the month)`
        : deadline;
    let supportedCondition: string;
    if (row.kind === "full-life") {
      supportedCondition = `Red Hat lists ${label} as a RHEL ${entry.osMajor} Full Life Application Stream coextensive with the host release, so its support inherits the RHEL ${entry.osMajor} maintenance support end date ${deadline} from the Red Hat life cycle API.`;
    } else if (row.kind === "rolling") {
      supportedCondition = `Red Hat lists ${label} as a RHEL ${entry.osMajor} Rolling Application Stream fully supported for the full life of the RHEL ${entry.osMajor} major release through ${deadline}, inherited from the Red Hat life cycle API.`;
    } else if (row.kind === "retired-rolling") {
      supportedCondition = `Red Hat lists ${label} as a RHEL ${entry.osMajor} retired Rolling Application Stream whose maintenance support ended in ${monthText}.`;
    } else {
      supportedCondition = `Red Hat lists ${label} on RHEL ${entry.osMajor} through ${monthText}.`;
    }
    const baseId = `distro.redhat.appstream.rhel${entry.osMajor}.${entry.module}.${entry.stream}`;
    const supported: SupportContextClaim = {
      id: `${baseId}.supported`,
      layer: "distribution",
      purl: entry.purl,
      vers,
      status: "supported",
      scope,
      effectiveFrom,
      effectiveTo: deadline,
      conditions: [supportedCondition],
      sources,
    };
    const streamClaims: SupportContextClaim[] = [supported];
    if (deadline < observedAt) {
      streamClaims.push({
        id: `${baseId}.end-of-life`,
        layer: "distribution",
        purl: entry.purl,
        vers,
        status: "end-of-life",
        scope,
        effectiveFrom: nextDay(deadline),
        conditions: [
          `Red Hat's support window for ${label} on RHEL ${entry.osMajor} ended on ${deadline} (published as ${row.deadlineMonth ? monthLabel(row.deadlineMonth) : deadline}); the stream is past distribution end of life.`,
        ],
        sources,
      });
    }
    streamClaims.sort((left, right) => left.id.localeCompare(right.id));
    claims.push(...streamClaims);
    entries.push({
      key: entry.key,
      entry,
      row,
      state: "verified",
      deadline,
      deadlineSource,
      inheritance,
      claims: streamClaims,
    });
  }
  claims.sort((left, right) => left.id.localeCompare(right.id));
  return { claims, entries, notes };
}

export interface RhelTableSnapshot {
  source: string;
  url: string;
  accessedAt: string;
  sha256: string;
  pointer: string;
  complete: boolean;
  rows: RhelAppstreamRow[];
  notes: string[];
}

export interface RhelConstraintsSnapshot {
  source: string;
  url: string;
  accessedAt: string;
  sha256: string;
  pointer: string;
  complete: boolean;
  platforms: RhelPlatform[];
  aliases: { key: string; purl: string; aliasSource?: RhelAppstreamsAliasSource }[];
  unresolved: { key: string; reason: string }[];
}

export interface RhelAppstreamsSnapshotsFile {
  schemaVersion: "ebb.rhel-appstreams.snapshots.v1";
  observedAt: string;
  lifecycle: RhelTableSnapshot;
  historical: RhelTableSnapshot;
  constraints: RhelConstraintsSnapshot;
}

function sourceInput(selection: RhelAppstreamsSelection, url: string) {
  const input = selection.inputs.find((candidate) => candidate.url === url);
  if (!input) throw new Error(`The RHEL Application Streams selection has no input for ${url}.`);
  return input;
}

export function rhelAppstreamsSnapshotsFromSources(input: {
  selection: RhelAppstreamsSelection;
  observedAt: string;
  appstreamsBody: string;
  retiredBody: string;
  lifecycleBody: string;
  appstreams: RhelAppstreamsPageParse;
  retired: RhelAppstreamsPageParse;
  platforms: readonly RhelPlatform[];
}): RhelAppstreamsSnapshotsFile {
  const appInput = sourceInput(input.selection, rhelAppstreamsSources.appstreams.url);
  const retiredInput = sourceInput(input.selection, rhelAppstreamsSources.retiredRolling.url);
  const lifecycleInput = sourceInput(input.selection, rhelAppstreamsSources.lifecycle.url);
  return {
    schemaVersion: "ebb.rhel-appstreams.snapshots.v1",
    observedAt: input.observedAt,
    lifecycle: {
      source: "appstreams",
      url: appInput.url,
      accessedAt: appInput.accessedAt,
      sha256: createHash("sha256").update(input.appstreamsBody).digest("hex"),
      pointer: appInput.pointer,
      complete: input.appstreams.complete,
      rows: input.appstreams.rows,
      notes: input.appstreams.notes,
    },
    historical: {
      source: "retired-rolling",
      url: retiredInput.url,
      accessedAt: retiredInput.accessedAt,
      sha256: createHash("sha256").update(input.retiredBody).digest("hex"),
      pointer: retiredInput.pointer,
      complete: input.retired.complete,
      rows: input.retired.rows,
      notes: input.retired.notes,
    },
    constraints: {
      source: "lifecycle",
      url: lifecycleInput.url,
      accessedAt: lifecycleInput.accessedAt,
      sha256: createHash("sha256").update(input.lifecycleBody).digest("hex"),
      pointer: lifecycleInput.pointer,
      complete: input.platforms.length > 0,
      platforms: [...input.platforms],
      aliases: input.selection.entries.flatMap((entry) =>
        entry.purl && entry.aliasSource ? [{ key: entry.key, purl: entry.purl, aliasSource: entry.aliasSource }] : [],
      ),
      unresolved: input.selection.entries.flatMap((entry) =>
        entry.unresolvedReason ? [{ key: entry.key, reason: entry.unresolvedReason }] : [],
      ),
    },
  };
}

function snapshotRowIssue(row: unknown, label: string): string | undefined {
  if (!row || typeof row !== "object" || Array.isArray(row)) return `${label} is not an object`;
  const value = row as Partial<RhelAppstreamRow>;
  if (typeof value.osMajor !== "string" || !/^\d+$/u.test(value.osMajor)) return `${label}.osMajor is invalid`;
  if (!["short-lived", "full-life", "rolling", "dependent", "retired-rolling"].includes(value.kind ?? ""))
    return `${label}.kind is invalid`;
  if (typeof value.module !== "string" || !value.module.trim()) return `${label}.module is required`;
  if (typeof value.label !== "string" || !value.label.trim()) return `${label}.label is required`;
  if (value.stream !== null && typeof value.stream !== "string") return `${label}.stream is invalid`;
  for (const key of ["releaseMonth", "deadlineMonth"] as const)
    if (value[key] !== null && !/^\d{4}-\d{2}$/u.test(value[key] ?? "")) return `${label}.${key} is invalid`;
  if (!Array.isArray(value.notes) || !value.notes.every((note) => typeof note === "string"))
    return `${label}.notes must be strings`;
  if (typeof value.pointer !== "string" || !/^\/tables\/\d+\/rows\/\d+$/u.test(value.pointer))
    return `${label}.pointer is invalid`;
  return undefined;
}

function snapshotTableIssues(value: unknown, label: string): string | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return `${label} is not an object`;
  const snapshot = value as Partial<RhelTableSnapshot>;
  if (typeof snapshot.source !== "string" || !snapshot.source.trim()) return `${label}.source is required`;
  if (typeof snapshot.url !== "string" || !snapshot.url.startsWith("https://")) return `${label}.url must be https`;
  if (typeof snapshot.accessedAt !== "string" || !isIsoDate(snapshot.accessedAt))
    return `${label}.accessedAt must be YYYY-MM-DD`;
  if (typeof snapshot.sha256 !== "string" || !SHA256.test(snapshot.sha256))
    return `${label}.sha256 must be a SHA-256 hex string`;
  if (typeof snapshot.pointer !== "string" || !snapshot.pointer.startsWith("/"))
    return `${label}.pointer must be a JSON pointer`;
  if (typeof snapshot.complete !== "boolean") return `${label}.complete must be a boolean`;
  if (!Array.isArray(snapshot.notes) || !snapshot.notes.every((note) => typeof note === "string"))
    return `${label}.notes must be strings`;
  if (!Array.isArray(snapshot.rows)) return `${label}.rows must be a list`;
  for (const [index, row] of snapshot.rows.entries()) {
    const issue = snapshotRowIssue(row, `${label}.rows[${index}]`);
    if (issue) return issue;
  }
  return undefined;
}

export function validateRhelAppstreamsSnapshots(value: unknown): RhelAppstreamsSnapshotsFile {
  const fail = (message: string): never => {
    throw new Error(`Invalid RHEL Application Streams snapshots: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<RhelAppstreamsSnapshotsFile>;
  if (input.schemaVersion !== "ebb.rhel-appstreams.snapshots.v1") return fail("unexpected schemaVersion");
  if (typeof input.observedAt !== "string" || !isIsoDate(input.observedAt))
    return fail("observedAt must be YYYY-MM-DD");
  for (const section of ["lifecycle", "historical"] as const) {
    const issue = snapshotTableIssues(input[section], section);
    if (issue) return fail(issue);
  }
  const constraints = input.constraints;
  if (!constraints || typeof constraints !== "object" || Array.isArray(constraints))
    return fail("constraints is required");
  if (typeof constraints.source !== "string" || !constraints.source.trim())
    return fail("constraints.source is required");
  if (typeof constraints.url !== "string" || !constraints.url.startsWith("https://"))
    return fail("constraints.url must be https");
  if (typeof constraints.accessedAt !== "string" || !isIsoDate(constraints.accessedAt))
    return fail("constraints.accessedAt must be YYYY-MM-DD");
  if (typeof constraints.sha256 !== "string" || !SHA256.test(constraints.sha256))
    return fail("constraints.sha256 must be a SHA-256 hex string");
  if (typeof constraints.pointer !== "string" || !constraints.pointer.startsWith("/"))
    return fail("constraints.pointer must be a JSON pointer");
  if (typeof constraints.complete !== "boolean") return fail("constraints.complete must be a boolean");
  if (!Array.isArray(constraints.platforms) || constraints.platforms.length === 0)
    return fail("constraints.platforms must be non-empty");
  for (const [index, platform] of constraints.platforms.entries()) {
    if (
      !platform ||
      typeof platform.osMajor !== "string" ||
      !/^\d+$/u.test(platform.osMajor) ||
      typeof platform.ga !== "string" ||
      !isIsoDate(platform.ga) ||
      typeof platform.maintenanceEnd !== "string" ||
      !isIsoDate(platform.maintenanceEnd)
    )
      return fail(`constraints.platforms[${index}] is invalid`);
  }
  if (!Array.isArray(constraints.aliases)) return fail("constraints.aliases must be a list");
  for (const [index, alias] of constraints.aliases.entries()) {
    if (!alias || typeof alias.key !== "string" || typeof alias.purl !== "string")
      return fail(`constraints.aliases[${index}] is invalid`);
    if (alias.aliasSource !== undefined) {
      const source = alias.aliasSource;
      if (
        typeof source.title !== "string" ||
        !source.title.trim() ||
        typeof source.url !== "string" ||
        !source.url.startsWith("https://") ||
        typeof source.accessedAt !== "string" ||
        !isIsoDate(source.accessedAt)
      )
        return fail(`constraints.aliases[${index}].aliasSource is invalid`);
    }
  }
  if (!Array.isArray(constraints.unresolved)) return fail("constraints.unresolved must be a list");
  for (const [index, unresolved] of constraints.unresolved.entries()) {
    if (
      !unresolved ||
      typeof unresolved.key !== "string" ||
      typeof unresolved.reason !== "string" ||
      !unresolved.reason.trim()
    )
      return fail(`constraints.unresolved[${index}] is invalid`);
  }
  return input as RhelAppstreamsSnapshotsFile;
}

export async function readRhelAppstreamsSnapshots(
  path = RHEL_APPSTREAMS_SNAPSHOTS_PATH,
): Promise<RhelAppstreamsSnapshotsFile> {
  return validateRhelAppstreamsSnapshots(JSON.parse(await readFile(path, "utf8")) as unknown);
}

export interface RhelAppstreamsBaseline {
  schemaVersion: "ebb.rhel-appstreams.baseline.v1";
  capturedAt: string;
  selectionDigest: string;
  inputDigest: string;
  cursor: { offset: number; limit: number; next: number | null };
  eligibleKeys: string[];
  coveredKeys: string[];
  coverageDenominator: number;
  coverageNumerator: number;
  claimIds: string[];
  uniqueFacts: { count: number; keys: string[] };
}

export function rhelAppstreamsInputDigest(selection: RhelAppstreamsSelection): string {
  return createHash("sha256")
    .update(
      selection.inputs
        .map(({ url, accessedAt, sha256, pointer }) => `${url}\n${accessedAt}\n${sha256}\n${pointer}`)
        .sort()
        .join("\n"),
    )
    .digest("hex");
}

export function validateRhelAppstreamsBaseline(
  value: unknown,
  selection?: RhelAppstreamsSelection,
): RhelAppstreamsBaseline {
  const fail = (message: string): never => {
    throw new Error(`Invalid RHEL Application Streams baseline: ${message}`);
  };
  if (!value || typeof value !== "object" || Array.isArray(value)) return fail("not an object");
  const input = value as Partial<RhelAppstreamsBaseline>;
  if (input.schemaVersion !== "ebb.rhel-appstreams.baseline.v1") return fail("unexpected schemaVersion");
  if (typeof input.capturedAt !== "string" || !isIsoDate(input.capturedAt))
    return fail("capturedAt must be YYYY-MM-DD");
  if (typeof input.selectionDigest !== "string" || !SHA256.test(input.selectionDigest))
    return fail("selectionDigest must be a SHA-256 hex string");
  if (typeof input.inputDigest !== "string" || !SHA256.test(input.inputDigest))
    return fail("inputDigest must be a SHA-256 hex string");
  const cursor = input.cursor;
  if (
    !cursor ||
    typeof cursor !== "object" ||
    !Number.isSafeInteger(cursor.offset) ||
    cursor.offset < 0 ||
    !Number.isSafeInteger(cursor.limit) ||
    cursor.limit < 1 ||
    (cursor.next !== null && (!Number.isSafeInteger(cursor.next) || cursor.next <= cursor.offset))
  )
    return fail("cursor needs non-negative offset, positive limit and next offset or null");
  if (!Array.isArray(input.eligibleKeys) || input.eligibleKeys.length === 0)
    return fail("eligibleKeys must be non-empty");
  if (!input.eligibleKeys.every((key) => typeof key === "string" && /^rhel\d+\/[^/]+\/[^/]+$/u.test(key)))
    return fail("eligibleKeys must be RHEL major/module/stream keys");
  if (new Set(input.eligibleKeys).size !== input.eligibleKeys.length) return fail("eligibleKeys must be unique");
  if (!Array.isArray(input.coveredKeys)) return fail("coveredKeys must be a list");
  if (!input.coveredKeys.every((key) => typeof key === "string")) return fail("coveredKeys must be strings");
  const eligible = new Set(input.eligibleKeys);
  if (new Set(input.coveredKeys).size !== input.coveredKeys.length) return fail("coveredKeys must be unique");
  if (input.coveredKeys.some((key) => !eligible.has(key))) return fail("coveredKeys must be eligible keys");
  if (input.coverageDenominator !== input.eligibleKeys.length)
    return fail("coverageDenominator must equal eligibleKeys length");
  if (input.coverageNumerator !== input.coveredKeys.length)
    return fail("coverageNumerator must equal coveredKeys length");
  if (!Array.isArray(input.claimIds) || !input.claimIds.every((id) => typeof id === "string" && id.trim()))
    return fail("claimIds must be a list of claim IDs");
  if (
    !input.uniqueFacts ||
    typeof input.uniqueFacts !== "object" ||
    input.uniqueFacts.count !== input.uniqueFacts.keys?.length ||
    !Array.isArray(input.uniqueFacts.keys)
  )
    return fail("uniqueFacts must list its keys and count");
  if (selection) {
    if (input.selectionDigest !== selection.digest) return fail("selectionDigest does not match the selection");
    if (input.inputDigest !== rhelAppstreamsInputDigest(selection))
      return fail("inputDigest does not match the selection inputs");
    if (JSON.stringify(input.cursor) !== JSON.stringify(selection.cursor))
      return fail("cursor does not match the selection");
  }
  return input as RhelAppstreamsBaseline;
}

export async function readRhelAppstreamsBaseline(
  path = RHEL_APPSTREAMS_BASELINE_PATH,
  selection?: RhelAppstreamsSelection,
): Promise<RhelAppstreamsBaseline> {
  return validateRhelAppstreamsBaseline(JSON.parse(await readFile(path, "utf8")) as unknown, selection);
}

export function rhelAppstreamsImporter(selection: RhelAppstreamsSelection): Importer {
  return {
    id: "rhel-appstreams",
    ecosystem: "distro",
    description: `RHEL Application Streams support windows by RHEL major, module and stream from ${rhelAppstreamsSources.appstreams.title}`,
    sources: [rhelAppstreamsSources.appstreams, rhelAppstreamsSources.retiredRolling, rhelAppstreamsSources.lifecycle],
    async import(context) {
      const appstreamsBody = await context.fetchText(rhelAppstreamsSources.appstreams.url, {
        accept: "text/html",
      });
      const retiredBody = await context.fetchText(rhelAppstreamsSources.retiredRolling.url, {
        accept: "text/html",
      });
      const lifecycleBody = await context.fetchText(rhelAppstreamsSources.lifecycle.url);
      const appstreams = parseRhelAppstreamsPage(appstreamsBody);
      const retired = parseRetiredRollingPage(retiredBody);
      if (!appstreams.complete)
        throw new ImporterError("RHEL Application Streams page response is incomplete; keeping the prior snapshot.");
      if (!retired.complete)
        throw new ImporterError(
          "RHEL retired rolling streams page response is incomplete; keeping the prior snapshot.",
        );
      const platforms = parseRhelPlatforms(lifecycleBody);
      const observedAt = isoDate(context.now);
      const derivation = deriveRhelAppstreamsClaims(selection, { appstreams, retired, platforms }, observedAt);
      return {
        rules: [],
        supportContext: { claims: derivation.claims },
        notes: [...appstreams.notes, ...retired.notes, ...derivation.notes],
      };
    },
  };
}

function spliceSupportContext(text: string, registry: RegistryV2): string {
  const start = text.indexOf('\n  "supportContext": ');
  if (start < 0) throw new ImporterError("registry/distro.json has no supportContext member.");
  const block = JSON.stringify(registry.supportContext, null, 2).replaceAll("\n", "\n  ");
  return `${text.slice(0, start)}\n  "supportContext": ${block}\n}\n`;
}

const claimFacts = (claims: readonly SupportContextClaim[]) =>
  JSON.stringify(claims, (key, value: unknown) => (key === "accessedAt" ? undefined : value));

export interface RhelAppstreamsRefresh {
  selection: RhelAppstreamsSelection;
  baseline: RhelAppstreamsBaseline;
  registryText: string;
  snapshots: RhelAppstreamsSnapshotsFile;
  metric: ReturnType<typeof rhelAppstreamsCoverageReport>;
  draftHash: string;
}

/** Builds the refreshed files, or returns null when the claims did not change beyond source access dates. */
export async function refreshRhelAppstreams(input: {
  selection: RhelAppstreamsSelection;
  baseline: RhelAppstreamsBaseline;
  registryText: string;
  recording: Recording;
  appstreamsBody: string;
  retiredBody: string;
  lifecycleBody: string;
  appstreams: RhelAppstreamsPageParse;
  retired: RhelAppstreamsPageParse;
  platforms: readonly RhelPlatform[];
}): Promise<RhelAppstreamsRefresh | null> {
  const registry = JSON.parse(input.registryText) as RegistryV2;
  if (!registry.supportContext) throw new ImporterError("registry/distro.json has no supportContext member.");
  if (!input.appstreams.complete || !input.retired.complete)
    throw new ImporterError("A partial Red Hat lifecycle table response cannot replace the prior snapshot.");
  const observedAt = input.recording.recordedAt;
  const bodyByUrl = new Map<string, string>([
    [rhelAppstreamsSources.appstreams.url, input.appstreamsBody],
    [rhelAppstreamsSources.retiredRolling.url, input.retiredBody],
    [rhelAppstreamsSources.lifecycle.url, input.lifecycleBody],
  ]);
  const inputs = input.selection.inputs.map((source) => {
    const body = bodyByUrl.get(source.url);
    if (body === undefined) throw new ImporterError(`No refreshed response for ${source.url}.`);
    return {
      ...source,
      accessedAt: observedAt,
      sha256: createHash("sha256").update(body).digest("hex"),
    };
  });
  const core = {
    schemaVersion: input.selection.schemaVersion,
    selectionQuery: input.selection.selectionQuery,
    cursor: input.selection.cursor,
    capturedAt: observedAt,
    entries: input.selection.entries,
    inputs,
    skippedScopes: input.selection.skippedScopes,
  };
  const selection: RhelAppstreamsSelection = {
    ...core,
    digest: rhelAppstreamsSelectionDigest(core),
  };
  const derivation = deriveRhelAppstreamsClaims(
    selection,
    { appstreams: input.appstreams, retired: input.retired, platforms: input.platforms },
    observedAt,
  );
  const claims = registry.supportContext.claims ?? [];
  const firstRedhat = claims.findIndex((claim) => claim.id.startsWith("distro.redhat.appstream."));
  const others = claims.filter((claim) => !claim.id.startsWith("distro.redhat.appstream."));
  const position =
    firstRedhat < 0
      ? others.length
      : claims.slice(0, firstRedhat).filter((claim) => !claim.id.startsWith("distro.redhat.appstream.")).length;
  const previous = claims.filter((claim) => claim.id.startsWith("distro.redhat.appstream."));
  if (claimFacts(previous) === claimFacts(derivation.claims)) return null;
  const baseline = validateRhelAppstreamsBaseline(
    {
      ...input.baseline,
      selectionDigest: selection.digest,
      inputDigest: rhelAppstreamsInputDigest(selection),
    },
    selection,
  );
  const snapshots = validateRhelAppstreamsSnapshots(
    rhelAppstreamsSnapshotsFromSources({
      selection,
      observedAt,
      appstreamsBody: input.appstreamsBody,
      retiredBody: input.retiredBody,
      lifecycleBody: input.lifecycleBody,
      appstreams: input.appstreams,
      retired: input.retired,
      platforms: input.platforms,
    }),
  );
  const merged: RegistryV2 = {
    ...registry,
    supportContext: {
      ...registry.supportContext,
      claims: [...others.slice(0, position), ...derivation.claims, ...others.slice(position)],
    },
  };
  const registryText = spliceSupportContext(input.registryText, merged);
  const importer = rhelAppstreamsImporter(selection);
  const first = await runImporter(importer, replayContext(input.recording));
  const second = await runImporter(importer, replayContext(input.recording));
  const draftHash = createHash("sha256")
    .update(`${JSON.stringify(first, null, 2)}\n`)
    .digest("hex");
  const metric = rhelAppstreamsCoverageReport({
    selection,
    baseline,
    snapshots,
    appstreams: input.appstreams,
    retired: input.retired,
    platforms: input.platforms,
    registry: JSON.parse(registryText) as RegistryV2,
    measuredAt: selection.capturedAt,
    replayIdentical: JSON.stringify(first) === JSON.stringify(second),
  });
  return { selection, baseline, registryText, snapshots, metric, draftHash };
}

/** Update one importer's expected replay draft hash, keeping keys sorted for stable formatting. */
export async function writeExpectedDraftHash(
  id: string,
  hash: string,
  path = "tests/importers/recordings/kit/expected-sha256.json",
): Promise<void> {
  const expected = JSON.parse(await readFile(path, "utf8")) as Record<string, string>;
  expected[id] = hash;
  const sorted = Object.fromEntries(Object.entries(expected).sort(([left], [right]) => left.localeCompare(right)));
  await writeFile(path, `${JSON.stringify(sorted, null, 2)}\n`);
}

async function recordRhelAppstreams(): Promise<void> {
  const selection = await readRhelAppstreamsSelection();
  const baseline = await readRhelAppstreamsBaseline(RHEL_APPSTREAMS_BASELINE_PATH, selection);
  const registryText = await readFile("registry/distro.json", "utf8");
  const day = isoDate(new Date());
  const live = await scanCheckpoint(liveContext(), ".cache/rhel-appstreams", day, 10);
  const recorder = recordingContext(live);
  const appstreamsBody = await recorder.context.fetchText(rhelAppstreamsSources.appstreams.url, {
    accept: "text/html",
  });
  const retiredBody = await recorder.context.fetchText(rhelAppstreamsSources.retiredRolling.url, {
    accept: "text/html",
  });
  const lifecycleBody = await recorder.context.fetchText(rhelAppstreamsSources.lifecycle.url);
  const appstreams = parseRhelAppstreamsPage(appstreamsBody);
  const retired = parseRetiredRollingPage(retiredBody);
  if (!appstreams.complete)
    throw new ImporterError("RHEL Application Streams page response is incomplete; keeping the prior snapshot.");
  if (!retired.complete)
    throw new ImporterError("RHEL retired rolling streams page response is incomplete; keeping the prior snapshot.");
  const platforms = parseRhelPlatforms(lifecycleBody);
  const recording = recorder.recording("rhel-appstreams");
  const refreshed = await refreshRhelAppstreams({
    selection,
    baseline,
    registryText,
    recording,
    appstreamsBody,
    retiredBody,
    lifecycleBody,
    appstreams,
    retired,
    platforms,
  });
  if (!refreshed) {
    console.log("RHEL Application Streams are unchanged.");
    return;
  }
  await writeRecording(RHEL_APPSTREAMS_RECORDING_PATH, recording);
  await writeFile(RHEL_APPSTREAMS_SELECTION_PATH, serializeRhelAppstreamsSelection(refreshed.selection));
  await writeFile(RHEL_APPSTREAMS_BASELINE_PATH, `${JSON.stringify(refreshed.baseline, null, 2)}\n`);
  await writeFile(RHEL_APPSTREAMS_SNAPSHOTS_PATH, `${JSON.stringify(refreshed.snapshots, null, 2)}\n`);
  await writeFile("registry/distro.json", refreshed.registryText);
  await writeFile("metrics/coverage/rhel-appstreams.json", `${JSON.stringify(refreshed.metric, null, 2)}\n`);
  await writeExpectedDraftHash("rhel-appstreams", refreshed.draftHash);
  console.log("Recorded RHEL Application Streams lifecycle data.");
}

async function main(args: string[]): Promise<void> {
  const { values } = parseArgs({ args, options: { record: { type: "boolean" } } });
  if (!values.record) throw new ImporterError("Pass --record to refresh the RHEL Application Streams files.");
  await recordRhelAppstreams();
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}

export interface RhelAppstreamsCoverageItem {
  key: string;
  osMajor: string;
  module: string;
  stream: string;
  purl: string | null;
  version: string;
  nonmatchingVersion: string;
  state: "verified" | "unresolved";
  observationKind: RhelAppstreamsKind;
  rowPointer: string | null;
  deadline: string | null;
  deadlineSource: RhelDerivedRecord["deadlineSource"] | null;
  inheritance: RhelDerivedRecord["inheritance"] | null;
  unresolvedReason?: string;
  claims: string[];
  evidence: { claimId: string; title: string; url: string; accessedAt: string }[];
}

/** Build the checked-in coverage report from the frozen selection, baseline, replay and registry. */
export function rhelAppstreamsCoverageReport(input: {
  selection: RhelAppstreamsSelection;
  baseline: RhelAppstreamsBaseline;
  snapshots?: RhelAppstreamsSnapshotsFile;
  appstreams: RhelAppstreamsPageParse;
  retired: RhelAppstreamsPageParse;
  platforms: readonly RhelPlatform[];
  registry: Pick<RegistryV2, "supportContext">;
  measuredAt: string;
  replayIdentical?: boolean;
}) {
  const { selection, baseline, appstreams, retired, platforms, registry, measuredAt } = input;
  if (baseline.selectionDigest !== selection.digest)
    throw new Error("The RHEL Application Streams baseline does not match the frozen selection.");
  if (baseline.inputDigest !== rhelAppstreamsInputDigest(selection))
    throw new Error("The RHEL Application Streams baseline does not match the selection inputs.");
  if (input.snapshots) {
    const snapshots = input.snapshots;
    if (snapshots.lifecycle.sha256 !== sourceInput(selection, rhelAppstreamsSources.appstreams.url).sha256)
      throw new Error("The RHEL Application Streams snapshot digest does not match the frozen input.");
    if (snapshots.historical.sha256 !== sourceInput(selection, rhelAppstreamsSources.retiredRolling.url).sha256)
      throw new Error("The RHEL retired rolling snapshot digest does not match the frozen input.");
    if (snapshots.constraints.sha256 !== sourceInput(selection, rhelAppstreamsSources.lifecycle.url).sha256)
      throw new Error("The RHEL life cycle snapshot digest does not match the frozen input.");
    if (JSON.stringify(snapshots.lifecycle.rows) !== JSON.stringify(appstreams.rows))
      throw new Error("Replay produced different Application Streams rows than the checked-in snapshot.");
    if (JSON.stringify(snapshots.historical.rows) !== JSON.stringify(retired.rows))
      throw new Error("Replay produced different retired rolling rows than the checked-in snapshot.");
    if (JSON.stringify(snapshots.constraints.platforms) !== JSON.stringify([...platforms]))
      throw new Error("Replay produced different RHEL platform dates than the checked-in snapshot.");
  }
  const observedAt = selection.capturedAt;
  const derivation = deriveRhelAppstreamsClaims(selection, { appstreams, retired, platforms }, observedAt);
  const replayedKeys = derivation.entries.map(({ key }) => key);
  if (
    replayedKeys.length !== baseline.eligibleKeys.length ||
    replayedKeys.some((key, index) => key !== baseline.eligibleKeys[index])
  )
    throw new Error("Replay produced different eligible keys than the frozen baseline.");
  const registryClaims = registry.supportContext?.claims ?? [];
  const cohortClaims = registryClaims
    .filter((claim) => claim.id.startsWith("distro.redhat.appstream."))
    .sort((left, right) => left.id.localeCompare(right.id));
  if (JSON.stringify(cohortClaims) !== JSON.stringify(derivation.claims))
    throw new Error("The promoted RHEL Application Streams claims do not match the replayed claims.");
  const recordsByKey = new Map(derivation.entries.map((record) => [record.key, record]));
  const items: RhelAppstreamsCoverageItem[] = baseline.eligibleKeys.map((key) => {
    const record = recordsByKey.get(key);
    if (!record) throw new Error(`The frozen key ${key} is missing from the replay.`);
    const claims = record.claims;
    const evidence = [
      ...new Map(
        claims
          .flatMap((claim) =>
            claim.sources.map((source) => ({
              claimId: claim.id,
              title: source.title,
              url: source.url,
              accessedAt: source.accessedAt,
            })),
          )
          .map((entry) => [`${entry.claimId}\n${entry.url}`, entry]),
      ).values(),
    ];
    return {
      key,
      osMajor: record.entry.osMajor,
      module: record.entry.module,
      stream: record.entry.stream,
      purl: record.entry.purl ?? null,
      version: record.entry.version,
      nonmatchingVersion: record.entry.nonmatchingVersion,
      state: record.state,
      observationKind: record.row?.kind ?? record.entry.kind,
      rowPointer: record.row?.pointer ?? null,
      deadline: record.deadline ?? null,
      deadlineSource: record.deadlineSource ?? null,
      inheritance: record.inheritance ?? null,
      ...(record.unresolvedReason ? { unresolvedReason: record.unresolvedReason } : {}),
      claims: claims.map(({ id }) => id).sort(),
      evidence,
    };
  });
  const covered = items.filter(({ state }) => state === "verified");
  const unresolved = items.filter(({ state }) => state === "unresolved");
  const supportedOrRetired = (item: RhelAppstreamsCoverageItem): "supported" | "end-of-life" =>
    item.deadline !== null && item.deadline < observedAt ? "end-of-life" : "supported";
  let checkedCases = 0;
  let verifiedCases = 0;
  const probe = (purl: string, version: string, context: Record<string, string>) => {
    const normalized = normalizeSupportContext(purl, context).context;
    const report = resolveSupportContext({
      purl,
      version,
      normalizedVersion: version,
      asOf: measuredAt,
      context: normalized,
      snapshot: { source: "coverage", version: null, contentDigest: null },
      claims: registryClaims,
    });
    return report.layers.find(({ layer }) => layer === "distribution")?.status;
  };
  for (const item of covered) {
    if (!item.purl) continue;
    const context = { distribution: "redhat", release: item.osMajor, stream: item.stream };
    checkedCases += 2;
    if (probe(item.purl, item.version, context) === supportedOrRetired(item)) verifiedCases++;
    const claim = derivation.claims.find(({ id }) => id === item.claims[0]);
    if (claim && !versContains(parseVersLenient(claim.vers), item.nonmatchingVersion)) verifiedCases++;
  }
  const sources = selection.inputs.map(({ url, accessedAt, sha256, pointer }) => ({
    url,
    accessedAt,
    ageDays: Math.max(0, dayNumber(measuredAt) - dayNumber(accessedAt)),
    sha256,
    pointer,
  }));
  const uniqueFacts = {
    count: covered.length,
    baseline: baseline.uniqueFacts.count,
    growth: covered.length - baseline.uniqueFacts.count,
  };
  return metric({
    measuredAt,
    commit: null,
    selection: {
      path: "tools/importers/selection/rhel-appstreams.json",
      query: selection.selectionQuery,
      cursor: selection.cursor,
      capturedAt: selection.capturedAt,
      digest: selection.digest,
    },
    baseline: {
      path: RHEL_APPSTREAMS_BASELINE_PATH,
      inputDigest: baseline.inputDigest,
      selectionDigest: baseline.selectionDigest,
      denominator: baseline.coverageDenominator,
      numerator: baseline.coverageNumerator,
      unresolved: baseline.coverageDenominator - baseline.coverageNumerator,
      claims: baseline.claimIds,
    },
    coverage: {
      numerator: covered.length,
      denominator: items.length,
      unknowns: unresolved.length,
      rate: items.length ? covered.length / items.length : 0,
      growth: covered.length - baseline.coverageNumerator,
      items,
    },
    uniqueVerifiedFacts: uniqueFacts,
    inventoryGrowth: {
      baselineClaims: baseline.claimIds.length,
      claims: derivation.claims.map(({ id }) => id).sort(),
      addedClaims: derivation.claims
        .map(({ id }) => id)
        .filter((id) => !baseline.claimIds.includes(id))
        .sort(),
      verifiedFacts: uniqueFacts.growth,
    },
    unresolvedRecords: unresolved.map((item) => ({
      key: item.key,
      state: item.observationKind,
      reason: item.unresolvedReason ?? "No promoted claim matches the frozen key.",
    })),
    freshness: {
      measuredAt,
      maxAgeDays: 90,
      oldest: [...sources].sort((left, right) => left.accessedAt.localeCompare(right.accessedAt))[0]!.accessedAt,
      days: Math.max(...sources.map(({ ageDays }) => ageDays)),
      stale: sources.filter(({ ageDays }) => ageDays > 90).length,
      sources,
    },
    precision: {
      checkedCases,
      verifiedCases,
      ratio: checkedCases ? verifiedCases / checkedCases : 0,
    },
    replay: { identicalOnRepeat: input.replayIdentical ?? true },
    evidence: [
      ...new Map(
        covered
          .flatMap((item) =>
            item.evidence.map((entry) => ({
              key: item.key,
              purl: item.purl,
              version: item.version,
              claimId: entry.claimId,
              title: entry.title,
              url: entry.url,
              accessedAt: entry.accessedAt,
              claims: item.claims,
            })),
          )
          .map((entry) => [`${entry.key}\n${entry.claimId}\n${entry.url}`, entry]),
      ).values(),
    ].sort(
      (left, right) =>
        left.key.localeCompare(right.key) ||
        left.claimId.localeCompare(right.claimId) ||
        left.url.localeCompare(right.url),
    ),
  });
}

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / 86_400_000;
}
