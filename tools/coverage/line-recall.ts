/**
 * Offline line-recall measurement: join the expected library release lines from
 * registry publication history to registry rules and classify every uncovered line.
 *
 *   node dist/tools/coverage/line-recall.js --write
 *   node dist/tools/coverage/line-recall.js --as-of YYYY-MM-DD --checkout COMMIT [--out DIR]
 *
 * Never fetches the network.
 */

import { mkdir, readdir, readFile, unlink, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import { purlIdentity } from "../../src/purl.js";
import { isComponentRule, isIsoDate, type RegistryV2Rule } from "../../src/registry.js";
import { ruleCoversLineRange } from "../../src/rule-versions.js";
import { versContains } from "../../src/vers.js";
import { metric } from "../metrics/header.js";
import { loadRegistries } from "../sources/check-sources.js";
import { weekOf } from "./history.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");
const EXPECTED_DIRECTORY = "tools/coverage/expected/libraries";
const COHORT_FILE = "cohort.json";

export const GAP_REASONS = ["no-official-policy", "unclear-source", "not-yet-imported"] as const;
export type GapReason = (typeof GAP_REASONS)[number];

export interface ExpectedLibraryLine {
  id: string;
  sampleVersion: string;
  lineVers: string;
}

export interface ExpectedLibrarySource {
  title: string;
  url: string;
  accessedAt: string;
}

export interface ExpectedLibrary {
  schemaVersion: "ebb.library-lines.v1";
  library: string;
  purl: string;
  purls: string[];
  ecosystem: string;
  reviewedAt: string;
  sources: ExpectedLibrarySource[];
  lines: ExpectedLibraryLine[];
}

export interface LibraryReason {
  reason: GapReason;
  lines?: Record<string, GapReason>;
  note?: string;
}

export interface LibraryCohort {
  schemaVersion: "ebb.library-cohort.v1";
  reviewedAt: string;
  source: string;
  identityTypes: string[];
  libraries: string[];
  gaps: Record<string, LibraryReason>;
}

interface PublicationLine {
  id: string;
  first: string;
  latest?: string;
}

export interface PublicationHistory {
  schemaVersion: string;
  products: {
    id: string;
    purls: string[];
    history: {
      source: { url: string; accessedAt: string };
      lines: PublicationLine[];
    };
  }[];
}

export interface LineRecallGap {
  library: string;
  purl: string;
  line: string;
  sampleVersion: string;
  reason: GapReason;
}

export interface LineRecallMetric {
  schemaVersion: "ebb.metrics.v1";
  measuredAt: string;
  commit: string;
  checkout: string;
  asOf: string;
  week: string;
  cohort: { libraries: number; lines: number };
  covered: number;
  gaps: number;
  recall: number | null;
  byReason: Record<GapReason, number>;
  items: LineRecallGap[];
}

function isGapReason(value: unknown): value is GapReason {
  return typeof value === "string" && (GAP_REASONS as readonly string[]).includes(value);
}

function ecosystemOf(purl: string): string {
  const match = /^pkg:([^/]+)\//u.exec(purl);
  if (!match?.[1]) throw new Error(`Unsupported purl ${purl}.`);
  return match[1];
}

const LIBRARY_ECOSYSTEMS = new Set(["npm", "pypi", "maven", "nuget", "gem", "composer"]);
// Registry rules put prerelease markers on the upper bound; match that convention so line ranges overlap.
const UPPER_BOUND_MARKERS: Record<string, string> = {
  npm: "-0",
  pypi: ".dev0",
  maven: "-alpha",
  nuget: "-0",
  gem: ".a",
  composer: "-0",
  semver: "-0",
};

function lineVersForScheme(scheme: string, id: string): string | undefined {
  const marker = UPPER_BOUND_MARKERS[scheme];
  if (!marker) return undefined;
  const match = /^(\d+)\.(\d+|x)$/u.exec(id);
  if (!match?.[1] || !match[2]) return undefined;
  const major = Number(match[1]);
  const twoPart = scheme === "pypi";
  const bound = (majorPart: number, minorPart?: number) =>
    twoPart
      ? minorPart === undefined
        ? `${majorPart}`
        : `${majorPart}.${minorPart}`
      : `${majorPart}.${minorPart ?? 0}.0`;
  const lower = match[2] === "x" ? bound(major) : bound(major, Number(match[2]));
  const upper = match[2] === "x" ? bound(major + 1) : bound(major, Number(match[2]) + 1);
  return `vers:${scheme}/>=${lower}|<${upper}${marker}`;
}

export function lineVersFor(ecosystem: string, id: string): string {
  if (!LIBRARY_ECOSYSTEMS.has(ecosystem)) throw new Error(`Unsupported library ecosystem ${ecosystem}.`);
  const vers = lineVersForScheme(ecosystem, id);
  if (!vers) throw new Error(`Unsupported release line ${id}.`);
  return vers;
}

export async function loadPublicationHistory(root = ROOT): Promise<PublicationHistory> {
  const value = JSON.parse(await readFile(join(root, "registry/tables/release-history.json"), "utf8")) as {
    schemaVersion?: unknown;
    products?: unknown;
  };
  if (typeof value.schemaVersion !== "string" || !Array.isArray(value.products)) {
    throw new Error("registry/tables/release-history.json must contain a product publication history.");
  }
  return value as PublicationHistory;
}

export async function loadLibraryCohort(root = ROOT): Promise<LibraryCohort> {
  const raw = JSON.parse(await readFile(join(root, EXPECTED_DIRECTORY, COHORT_FILE), "utf8")) as unknown;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid library cohort.");
  const value = raw as Partial<LibraryCohort>;
  if (
    value.schemaVersion !== "ebb.library-cohort.v1" ||
    typeof value.reviewedAt !== "string" ||
    !isIsoDate(value.reviewedAt) ||
    typeof value.source !== "string" ||
    !Array.isArray(value.identityTypes) ||
    value.identityTypes.some((type) => typeof type !== "string") ||
    !Array.isArray(value.libraries) ||
    value.libraries.some((id) => typeof id !== "string") ||
    !value.gaps ||
    typeof value.gaps !== "object" ||
    Array.isArray(value.gaps)
  ) {
    throw new Error("Invalid library cohort.");
  }
  if (
    new Set(value.libraries).size !== value.libraries.length ||
    new Set(value.identityTypes).size !== value.identityTypes.length
  ) {
    throw new Error("Library cohort identities must be unique.");
  }
  for (const [id, entry] of Object.entries(value.gaps)) {
    if (!entry || typeof entry !== "object" || Array.isArray(entry)) throw new Error(`Invalid gaps entry for ${id}.`);
    if (!isGapReason(entry.reason)) throw new Error(`Invalid gap reason for ${id}.`);
    if (entry.lines !== undefined) {
      if (!entry.lines || typeof entry.lines !== "object" || Array.isArray(entry.lines)) {
        throw new Error(`Invalid line gap reasons for ${id}.`);
      }
      for (const [line, reason] of Object.entries(entry.lines)) {
        if (!isGapReason(reason)) throw new Error(`Invalid gap reason for ${id} line ${line}.`);
      }
    }
    if (entry.note !== undefined && typeof entry.note !== "string") throw new Error(`Invalid gap note for ${id}.`);
  }
  return value as LibraryCohort;
}

export function cohortLibraryIds(history: PublicationHistory, identityTypes: readonly string[]): string[] {
  const types = new Set(identityTypes);
  return history.products
    .filter((product) => types.has(ecosystemOf(product.purls[0] ?? "")))
    .map((product) => product.id)
    .sort();
}

export function buildExpectedLibraries(history: PublicationHistory, cohort: LibraryCohort): ExpectedLibrary[] {
  const products = new Map(history.products.map((product) => [product.id, product]));
  const libraries: ExpectedLibrary[] = [];
  for (const id of cohort.libraries) {
    const product = products.get(id);
    if (!product) throw new Error(`Library cohort product ${id} is missing from publication history.`);
    const purl = product.purls[0];
    if (!purl) throw new Error(`Library cohort product ${id} has no package identity.`);
    const ecosystem = ecosystemOf(purl);
    if (!cohort.identityTypes.includes(ecosystem)) {
      throw new Error(`Library cohort product ${id} has out-of-scope ecosystem ${ecosystem}.`);
    }
    const lines = product.history.lines.map((line) => {
      const sampleVersion = line.latest ?? line.first;
      const lineVers = lineVersFor(ecosystem, line.id);
      if (!versContains(lineVers, sampleVersion)) {
        throw new Error(`Library ${id} line ${line.id} range ${lineVers} does not contain ${sampleVersion}.`);
      }
      return { id: line.id, sampleVersion, lineVers };
    });
    if (new Set(lines.map((line) => line.id)).size !== lines.length) {
      throw new Error(`Library cohort product ${id} has duplicate release lines.`);
    }
    libraries.push({
      schemaVersion: "ebb.library-lines.v1",
      library: id,
      purl,
      purls: product.purls,
      ecosystem,
      reviewedAt: product.history.source.accessedAt,
      sources: [
        {
          title: `Registry publication history for ${id}`,
          url: product.history.source.url,
          accessedAt: product.history.source.accessedAt,
        },
      ],
      lines,
    });
  }
  return libraries;
}

function serializeExpectedLibrary(library: ExpectedLibrary): string {
  const json = JSON.stringify(library, null, 2);
  const inline = `"purls": [${library.purls.map((purl) => JSON.stringify(purl)).join(", ")}]`;
  if (2 + inline.length + 1 > 120) return `${json}\n`;
  return `${json.replace(/"purls": \[\n(?:    "[^\n]+",?\n)+  \]/u, inline)}\n`;
}

export async function writeExpectedLibraries(libraries: readonly ExpectedLibrary[], root = ROOT): Promise<void> {
  const directory = join(root, EXPECTED_DIRECTORY);
  await mkdir(directory, { recursive: true });
  const expectedNames = new Set(libraries.map((library) => `${library.library}.json`));
  for (const name of await readdir(directory)) {
    if (name.endsWith(".json") && name !== COHORT_FILE && !expectedNames.has(name)) {
      await unlink(join(directory, name));
    }
  }
  for (const library of libraries) {
    await writeFile(join(directory, `${library.library}.json`), serializeExpectedLibrary(library));
  }
}

export async function loadExpectedLibraries(root = ROOT): Promise<ExpectedLibrary[]> {
  const directory = join(root, EXPECTED_DIRECTORY);
  const names = (await readdir(directory)).filter((name) => name.endsWith(".json") && name !== COHORT_FILE).sort();
  const libraries: ExpectedLibrary[] = [];
  for (const name of names) {
    const value = JSON.parse(await readFile(join(directory, name), "utf8")) as Partial<ExpectedLibrary>;
    if (
      value.schemaVersion !== "ebb.library-lines.v1" ||
      typeof value.library !== "string" ||
      `${value.library}.json` !== name ||
      typeof value.purl !== "string" ||
      !Array.isArray(value.purls) ||
      value.purls.length === 0 ||
      value.purls.some((purl) => typeof purl !== "string" || !purl.startsWith("pkg:")) ||
      new Set(value.purls).size !== value.purls.length ||
      !value.purls.includes(value.purl) ||
      typeof value.ecosystem !== "string" ||
      typeof value.reviewedAt !== "string" ||
      !Array.isArray(value.sources) ||
      value.sources.some(
        (source) =>
          !source ||
          typeof source.title !== "string" ||
          typeof source.url !== "string" ||
          typeof source.accessedAt !== "string",
      ) ||
      !Array.isArray(value.lines) ||
      value.lines.length === 0 ||
      value.lines.some(
        (line) =>
          !line ||
          typeof line.id !== "string" ||
          typeof line.sampleVersion !== "string" ||
          typeof line.lineVers !== "string",
      )
    ) {
      throw new Error(`${name} must be an ExpectedLibrary object.`);
    }
    if (new Set(value.lines.map((line) => line.id)).size !== value.lines.length) {
      throw new Error(`${name} has duplicate release lines.`);
    }
    libraries.push(value as ExpectedLibrary);
  }
  if (libraries.length === 0) throw new Error("No expected library release lines found.");
  return libraries;
}

export async function loadLineRecallRules(root = ROOT): Promise<RegistryV2Rule[]> {
  const registries = await loadRegistries(join(root, "registry"));
  return registries.flatMap(({ registry }) => registry.rules).filter(isComponentRule);
}

function coversLine(rule: RegistryV2Rule, line: ExpectedLibraryLine): boolean {
  try {
    const scheme = /^vers:([^/]+)\//u.exec(rule.vers)?.[1];
    const lineScheme = /^vers:([^/]+)\//u.exec(line.lineVers)?.[1];
    if (!scheme || !lineScheme) return false;
    const range = scheme === lineScheme ? line.lineVers : lineVersForScheme(scheme, line.id);
    return range !== undefined && ruleCoversLineRange(rule.vers, range);
  } catch {
    return false;
  }
}

export function measureLineRecall(
  libraries: readonly ExpectedLibrary[],
  cohort: LibraryCohort,
  rules: readonly RegistryV2Rule[],
  asOf: string,
  checkout: string,
): LineRecallMetric {
  if (!isIsoDate(asOf)) throw new Error("Line recall requires a valid YYYY-MM-DD UTC reference date.");
  if (!/^[a-f0-9]{40}$/u.test(checkout)) throw new Error("Line recall requires a full checkout commit.");
  const byReason = Object.fromEntries(GAP_REASONS.map((reason) => [reason, 0])) as Record<GapReason, number>;
  const items: LineRecallGap[] = [];
  let lines = 0;
  let covered = 0;
  for (const library of libraries) {
    const identities = new Set(library.purls.map((purl) => purlIdentity(purl)));
    const matching = rules.filter((rule) => identities.has(purlIdentity(rule.purl)));
    const reasons = cohort.gaps[library.library];
    for (const line of library.lines) {
      lines += 1;
      if (matching.some((rule) => coversLine(rule, line))) {
        covered += 1;
        continue;
      }
      const reason = reasons?.lines?.[line.id] ?? reasons?.reason;
      if (!reason) throw new Error(`Missing gap reason for ${library.library} ${line.id}.`);
      byReason[reason] += 1;
      items.push({
        library: library.library,
        purl: library.purl,
        line: line.id,
        sampleVersion: line.sampleVersion,
        reason,
      });
    }
  }
  return metric({
    asOf,
    checkout,
    week: weekOf(asOf),
    cohort: { libraries: libraries.length, lines },
    covered,
    gaps: items.length,
    recall: lines === 0 ? null : covered / lines,
    byReason,
    items,
  }) as unknown as LineRecallMetric;
}

export function formatLineRecallText(value: LineRecallMetric): string {
  const percentage = value.recall === null ? "n/a" : `${(value.recall * 100).toFixed(1)}%`;
  return [
    `Line recall (week of ${value.week}, as of ${value.asOf}): ${value.covered} of ${value.cohort.lines} lines covered (${percentage}); ${value.gaps} gaps.`,
    ...GAP_REASONS.map((reason) => `- ${reason}: ${value.byReason[reason]}`),
    "",
  ].join("\n");
}

function validateLineRecallMetric(value: unknown, name: string, expectedWeek?: string): LineRecallMetric {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw new Error(`Invalid line recall metric ${name}.`);
  const report = value as Partial<LineRecallMetric>;
  if (
    report.schemaVersion !== "ebb.metrics.v1" ||
    typeof report.measuredAt !== "string" ||
    !isIsoDate(report.measuredAt) ||
    report.measuredAt !== report.asOf ||
    typeof report.asOf !== "string" ||
    typeof report.week !== "string" ||
    weekOf(report.asOf) !== report.week ||
    (expectedWeek !== undefined && report.week !== expectedWeek) ||
    typeof report.commit !== "string" ||
    !/^[a-f0-9]{40}$/u.test(report.commit) ||
    typeof report.checkout !== "string" ||
    !/^[a-f0-9]{40}$/u.test(report.checkout) ||
    !report.cohort ||
    typeof report.cohort.libraries !== "number" ||
    typeof report.cohort.lines !== "number" ||
    !Number.isSafeInteger(report.cohort.libraries) ||
    !Number.isSafeInteger(report.cohort.lines) ||
    report.cohort.libraries < 0 ||
    report.cohort.lines < 0 ||
    typeof report.covered !== "number" ||
    !Number.isSafeInteger(report.covered) ||
    report.covered < 0 ||
    typeof report.gaps !== "number" ||
    !Number.isSafeInteger(report.gaps) ||
    report.gaps < 0 ||
    !report.byReason ||
    typeof report.byReason !== "object" ||
    !Array.isArray(report.items)
  ) {
    throw new Error(`Invalid line recall metric ${name}.`);
  }
  if (report.covered + report.gaps !== report.cohort.lines || report.gaps !== report.items.length) {
    throw new Error(`Line recall counts disagree in ${name}.`);
  }
  const expectedRecall = report.cohort.lines === 0 ? null : report.covered / report.cohort.lines;
  if (report.recall !== expectedRecall) throw new Error(`Line recall rate disagrees in ${name}.`);
  const counts = Object.fromEntries(GAP_REASONS.map((reason) => [reason, 0])) as Record<GapReason, number>;
  const keys = new Set<string>();
  for (const item of report.items) {
    if (
      !item ||
      typeof item.library !== "string" ||
      typeof item.purl !== "string" ||
      typeof item.line !== "string" ||
      typeof item.sampleVersion !== "string" ||
      !isGapReason(item.reason)
    ) {
      throw new Error(`Invalid line recall gap in ${name}.`);
    }
    const key = `${item.library}/${item.line}`;
    if (keys.has(key)) throw new Error(`Duplicate line recall gap ${key} in ${name}.`);
    keys.add(key);
    counts[item.reason] += 1;
  }
  for (const reason of GAP_REASONS) {
    if (report.byReason[reason] !== counts[reason]) throw new Error(`Line recall reason count disagrees in ${name}.`);
  }
  return report as LineRecallMetric;
}

export async function loadLineRecallWeeks(directory: string): Promise<LineRecallMetric[]> {
  const files = await readdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "ENOENT") return [];
    throw error;
  });
  const weeks: LineRecallMetric[] = [];
  for (const file of files.filter((entry) => /^\d{4}-\d{2}-\d{2}\.json$/u.test(entry)).sort()) {
    const name = `${file}`;
    const value = JSON.parse(await readFile(join(directory, file), "utf8")) as unknown;
    weeks.push(validateLineRecallMetric(value, name, file.slice(0, 10)));
  }
  return weeks.sort((left, right) => left.week.localeCompare(right.week));
}

async function main(argv: string[]): Promise<void> {
  const { values } = parseArgs({
    args: argv,
    options: {
      write: { type: "boolean" },
      "as-of": { type: "string" },
      checkout: { type: "string" },
      out: { type: "string" },
    },
  });
  const root = fileURLToPath(new URL("../../..", import.meta.url));
  if (values.write) {
    const [cohort, history] = await Promise.all([loadLibraryCohort(root), loadPublicationHistory(root)]);
    const libraries = buildExpectedLibraries(history, cohort);
    await writeExpectedLibraries(libraries, root);
    console.log(`Wrote ${libraries.length} library expected lists.`);
    return;
  }
  const asOf = values["as-of"];
  const checkout = values.checkout;
  if (!asOf || !isIsoDate(asOf) || !checkout || !/^[a-f0-9]{40}$/u.test(checkout)) {
    throw new Error("Expected --as-of YYYY-MM-DD and --checkout COMMIT, or --write.");
  }
  const [cohort, libraries, rules] = await Promise.all([
    loadLibraryCohort(root),
    loadExpectedLibraries(root),
    loadLineRecallRules(root),
  ]);
  const report = measureLineRecall(libraries, cohort, rules, asOf, checkout);
  const text = formatLineRecallText(report);
  if (values.out) {
    await mkdir(values.out, { recursive: true });
    const path = join(values.out, `${report.week}.json`);
    await writeFile(path, `${JSON.stringify(report, null, 2)}\n`);
    process.stdout.write(text);
    console.log(`Wrote ${path}`);
  } else {
    process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
  }
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main(process.argv.slice(2)).catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
