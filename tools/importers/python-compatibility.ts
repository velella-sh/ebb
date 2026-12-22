import { readFile } from "node:fs/promises";
import { createCompatibilityReader, type CompatibilityRow, type CompatibilityTable } from "../../src/compat.js";
import { purlIdentity } from "../../src/purl.js";
import { versionScheme } from "../../src/vers.js";
import { isoDate } from "./canonical.js";
import type { CompatibilityImporter, CompatibilityImporterOutput, ImporterContext } from "./types.js";
import {
  pythonCompatibilityEligibleKeys,
  readPythonCompatibilitySelection,
  type PythonCompatibilitySelection,
} from "./selection/python-compatibility.js";
import { pageText } from "../vendor-drift/content.js";

export const PYTHON_COMPATIBILITY_ID = "python-compatibility";
const SCHEMA = "https://velella.sh/ebb/api/v1/schemas/compat.v1.schema.json";
const PYTHON = "pkg:generic/python";
const DJANGO_URL = "https://docs.djangoproject.com/en/6.1/faq/install/";
const DJANGO_SOURCE_URL = `${DJANGO_URL}#what-python-version-can-i-use-with-django`;
const FLASK_URL = "https://flask.palletsprojects.com/en/stable/changes/";
const FASTAPI_URL = "https://fastapi.tiangolo.com/release-notes/";
const NUMPY_NOTES = ["2.2.0", "2.3.0", "2.4.0", "2.5.0"] as const;
const PANDAS_23_URL = "https://pandas.pydata.org/pandas-docs/version/2.3/getting_started/install.html";
const PANDAS_30_URL = "https://pandas.pydata.org/docs/whatsnew/v3.0.0.html";
const DJANGO_NOTE = "Django officially supports the latest micro release of each listed Python line.";
const SCIENTIFIC_NOTE = "Minimum supported dependencies policy: https://scientific-python.org/specs/spec-0000/.";

export const PYTHON_COMPATIBILITY_SOURCES = [
  { title: "Django Python installation FAQ", url: DJANGO_SOURCE_URL },
  { title: "Flask changes", url: FLASK_URL },
  { title: "FastAPI Python runtime release notes", url: FASTAPI_URL },
  ...NUMPY_NOTES.map((version) => ({
    title: `NumPy ${version} release notes`,
    url: `https://numpy.org/doc/stable/release/${version}-notes.html`,
  })),
  { title: "pandas 2.3.0 Python requirements", url: PANDAS_23_URL },
  { title: "pandas 3.0.0 Python requirements", url: PANDAS_30_URL },
] as const;

function source(title: string, url: string, accessedAt: string) {
  return { title, url, accessedAt };
}

function pythonRange(min: string, maxExclusive: string): string {
  return `vers:pypi/>=${min}|<${maxExclusive}`;
}

function nextMinor(line: string): string {
  const [major, minor] = line.split(".").map(Number);
  return `${major}.${minor! + 1}`;
}

function lineNumber(line: string): number {
  const [major, minor] = line.split(".").map(Number);
  return major! * 1000 + minor!;
}

function nextAfterKnownPython(runtimeLines: readonly string[]): string {
  if (!runtimeLines.length) throw new Error("The Python compatibility selection has no runtime lines.");
  const latest = [...runtimeLines].sort((left, right) => lineNumber(left) - lineNumber(right)).at(-1)!;
  return nextMinor(latest);
}

function stableRows(subject: string, sourceValue: CompatibilityRow["source"], ranges: [string, string, string?][]) {
  return ranges.map(
    ([subjectVers, requires, note]): CompatibilityRow => ({
      subject,
      subjectVers: subjectVers.startsWith("vers:") ? subjectVers : `vers:pypi/${subjectVers}`,
      requires: [{ purl: PYTHON, vers: requires.startsWith("vers:") ? requires : `vers:pypi/${requires}` }],
      kind: "documented",
      source: sourceValue,
      ...(note ? { note } : {}),
    }),
  );
}

export interface ParsedPythonSupport {
  rows: CompatibilityRow[];
  notes: string[];
}

function tableRows(html: string): string[][][] {
  return [...html.matchAll(/<table\b[^>]*>([\s\S]*?)<\/table>/giu)].map((table) =>
    [...table[1]!.matchAll(/<tr\b[^>]*>([\s\S]*?)<\/tr>/giu)].map((row) =>
      [...row[1]!.matchAll(/<t[dh]\b[^>]*>([\s\S]*?)<\/t[dh]>/giu)].map((cell) => pageText(cell[1]!)),
    ),
  );
}

/** Parse the Django FAQ support table, including the patch release that added a Python line. */
export function parseDjangoPythonSupport(html: string, accessedAt: string): ParsedPythonSupport {
  const rows: CompatibilityRow[] = [];
  const notes: string[] = [];
  const table = tableRows(html).find((candidate) => candidate.some((cells) => /Django version/iu.test(cells[0] ?? "")));
  if (!table) return { rows, notes: ["Django FAQ: Python support table was not found."] };
  const sourceValue = source("Django Python installation FAQ", DJANGO_SOURCE_URL, accessedAt);
  const compare = versionScheme("pypi").compare;
  for (const cells of table) {
    const [line = "", pythonCell = ""] = cells.map((cell) => cell.trim());
    if (!/^\d+\.\d+$/u.test(line) || !pythonCell) continue;
    const versions: { line: string; added?: string }[] = [];
    for (const match of pythonCell.matchAll(/(\d+\.\d+)(?:\s*\(added in (\d+\.\d+\.\d+)\))?/gu)) {
      versions.push({ line: match[1]!, ...(match[2] ? { added: match[2] } : {}) });
    }
    if (!versions.length) {
      notes.push(`Django ${line}: no Python versions were listed.`);
      continue;
    }
    const base = versions.filter(({ added }) => !added).map(({ line: pythonLine }) => pythonLine);
    const additions = versions
      .filter(({ added }) => added)
      .map(({ line: pythonLine, added }) => ({ pythonLine, added: added! }))
      .sort((left, right) => compare(left.added, right.added));
    let supported = [...base];
    let start = line;
    const emit = (end: string) => {
      if (!supported.length) return;
      const sorted = [...supported].sort((left, right) => lineNumber(left) - lineNumber(right));
      const requires = pythonRange(sorted[0]!, nextMinor(sorted.at(-1)!));
      rows.push(...stableRows(`pkg:pypi/django`, sourceValue, [[`>=${start}|<${end}`, requires, DJANGO_NOTE]]));
    };
    for (const addition of additions) {
      emit(addition.added);
      supported = [...supported, addition.pythonLine];
      start = addition.added;
    }
    emit(nextMinor(line));
  }
  if (!rows.length) notes.push("Django FAQ: no positive Python support ranges were parsed.");
  return { rows, notes };
}

interface HtmlSection {
  heading: string;
  body: string;
}

function releaseSections(html: string, releaseHeading: RegExp): HtmlSection[] {
  const matches = [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/giu)]
    .map((match) => ({
      start: match.index ?? 0,
      end: (match.index ?? 0) + match[0].length,
      heading: pageText(match[1]!),
    }))
    .filter(({ heading }) => releaseHeading.test(heading));
  return matches.map((match, index) => ({
    heading: match.heading,
    body: html.slice(match.end, matches[index + 1]?.start ?? html.length),
  }));
}

/** Parse Flask change notes: each release line carries the latest documented minimum Python. */
export function parseFlaskPythonSupport(
  html: string,
  accessedAt: string,
  maxPythonExclusive = "3.16",
): ParsedPythonSupport {
  const notes: string[] = [];
  const compare = versionScheme("pypi").compare;
  const releases = releaseSections(html, /Version\s+\d+\.\d+\.\d+/u)
    .flatMap(({ heading, body }) => {
      const version = /Version\s+(\d+\.\d+\.\d+)/u.exec(heading)?.[1];
      if (!version) return [];
      const text = pageText(body);
      const drop = /Drop support for Python (\d+\.\d+)/iu.exec(text)?.[1];
      const require = /Require Python (\d+\.\d+)(?: or above)?/iu.exec(text)?.[1];
      const minimum = drop ? nextMinor(drop) : require;
      return [{ version, ...(minimum ? { minimum } : {}), pointer: `#version-${version.replaceAll(".", "-")}` }];
    })
    .sort((left, right) => compare(left.version, right.version));
  if (!releases.length) return { rows: [], notes: ["Flask changes: release notes were not found."] };

  const floor = "2.3.0";
  const lines = new Map<string, { minimum?: string; pointer: string }>();
  let carried: string | undefined;
  for (const release of releases) {
    const [major, minor] = release.version.split(".");
    const line = `${major}.${minor}`;
    if (release.minimum) carried = release.minimum;
    if (compare(release.version, floor) < 0) continue;
    if (release.minimum || !lines.has(line)) {
      lines.set(line, { ...(carried ? { minimum: carried } : {}), pointer: release.pointer });
    }
  }
  const ordered = [...lines.entries()].sort(([left], [right]) => lineNumber(left) - lineNumber(right));
  const rows: CompatibilityRow[] = [];
  for (const [index, [line, policy]] of ordered.entries()) {
    if (!policy.minimum) continue;
    const next = ordered[index + 1]?.[0] ?? nextMinor(line);
    const sourceValue = source(`Flask ${line} runtime changes`, FLASK_URL, accessedAt);
    rows.push(
      ...stableRows("pkg:pypi/flask", sourceValue, [
        [`>=${line}|<${next}`, pythonRange(policy.minimum, maxPythonExclusive)],
      ]),
    );
  }
  if (!rows.length) notes.push("Flask changes: no positive Python support ranges were parsed.");
  return { rows, notes };
}

/** Parse FastAPI release notes breakpoints and cap the final range at the next unreleased minor. */
export function parseFastapiPythonSupport(
  html: string,
  accessedAt: string,
  maxPythonExclusive = "3.16",
): ParsedPythonSupport {
  const notes: string[] = [];
  const compare = versionScheme("pypi").compare;
  const releases = releaseSections(html, /^\d+\.\d+\.\d+/u)
    .flatMap(({ heading, body }) => {
      const version = /^(\d+\.\d+\.\d+)/u.exec(heading)?.[1];
      if (!version) return [];
      const text = pageText(body);
      const drop = /Drop support for Python (\d+\.\d+)/iu.exec(text)?.[1];
      const require = /require Python (\d+\.\d+)(?: or above)?/iu.exec(text)?.[1];
      const minimum = drop ? nextMinor(drop) : require;
      return [{ version, ...(minimum ? { minimum } : {}) }];
    })
    .sort((left, right) => compare(left.version, right.version));
  if (!releases.length) return { rows: [], notes: ["FastAPI release notes: no release headings were found."] };

  const changes = releases.filter((release): release is { version: string; minimum: string } =>
    Boolean(release.minimum),
  );
  const latest = releases.at(-1)!.version;
  const [major, minor] = latest.split(".").map(Number);
  const cap = `${major}.${minor! + 1}.0`;
  const rows: CompatibilityRow[] = [];
  const sourceValue = source("FastAPI Python runtime release notes", FASTAPI_URL, accessedAt);
  for (const [index, change] of changes.entries()) {
    const end = changes[index + 1]?.version ?? cap;
    if (compare(change.version, "0.104.0") < 0) continue;
    rows.push(
      ...stableRows("pkg:pypi/fastapi", sourceValue, [
        [
          `>=${change.version}|<${end}`,
          pythonRange(change.minimum, maxPythonExclusive),
          "The release notes record the minimum Python version for this range.",
        ],
      ]),
    );
  }
  if (!rows.length) notes.push("FastAPI release notes: no positive Python support ranges were parsed.");
  return { rows, notes };
}

/** Parse a NumPy release note's explicit supported Python range into one release-line range. */
export function parseNumpyPythonSupport(html: string, version: string, accessedAt: string): ParsedPythonSupport {
  const text = pageText(html);
  const match = /supports Python versions (\d+\.\d+)-(\d+\.\d+)/iu.exec(text);
  if (!match) return { rows: [], notes: [`NumPy ${version}: no positive supported Python range was stated.`] };
  const [major, minor] = version.split(".");
  const sourceValue = source(
    `NumPy ${version} release notes`,
    `https://numpy.org/doc/stable/release/${version}-notes.html`,
    accessedAt,
  );
  const row: CompatibilityRow = {
    subject: "pkg:pypi/numpy",
    subjectVers: `vers:pypi/>=${major}.${minor}.0|<${major}.${Number(minor) + 1}.0`,
    requires: [{ purl: PYTHON, vers: pythonRange(match[1]!, nextMinor(match[2]!)) }],
    kind: "documented",
    source: sourceValue,
    note: SCIENTIFIC_NOTE,
  };
  return { rows: [row], notes: [] };
}

/** Parse pandas installation and what's-new statements without copying Requires-Python into documented support. */
export function parsePandasPythonSupport(
  install23: string,
  whatsnew30: string,
  accessedAt: string,
  maxPythonExclusive = "3.16",
): ParsedPythonSupport {
  const rows: CompatibilityRow[] = [];
  const notes: string[] = [];
  const installText = pageText(install23);
  const match = /Officially Python ([0-9.]+(?:,\s*[0-9.]+)*(?:\s+and\s+[0-9.]+)?)/u.exec(installText);
  if (match) {
    const lines = [...match[1]!.matchAll(/\d+\.\d+/gu)].map((entry) => entry[0]);
    lines.sort((left, right) => lineNumber(left) - lineNumber(right));
    rows.push(
      ...stableRows("pkg:pypi/pandas", source("pandas 2.3.0 Python requirements", PANDAS_23_URL, accessedAt), [
        [">=2.3.0|<3.0.0", pythonRange(lines[0]!, nextMinor(lines.at(-1)!))],
      ]),
    );
  } else notes.push("pandas 2.3.0: no positive Python version list was stated.");

  const minimum = /pandas 3\.0\.0 supports Python (\d+\.\d+) and higher/u.exec(pageText(whatsnew30))?.[1];
  if (minimum) {
    rows.push(
      ...stableRows("pkg:pypi/pandas", source("pandas 3.0.0 Python requirements", PANDAS_30_URL, accessedAt), [
        [">=3.0.0|<3.1.0", pythonRange(minimum, maxPythonExclusive)],
      ]),
    );
  } else notes.push("pandas 3.0.0: no positive minimum Python statement was stated.");
  return { rows, notes };
}

function skipNote(selection: PythonCompatibilitySelection): string[] {
  return selection.skippedScopes.map(({ scope, reason }) => `Skipped ${scope}: ${reason}`);
}

async function readSource(context: ImporterContext, url: string): Promise<string | undefined> {
  try {
    return await context.fetchText(url, { accept: "text/html" });
  } catch (error) {
    if (/HTTP 404\b/u.test((error as Error).message)) return undefined;
    throw error;
  }
}

/** Reads official framework release notes and emits only documented compatibility rows. */
export function pythonCompatibilityImporter(selection?: PythonCompatibilitySelection): CompatibilityImporter {
  return {
    format: "compatibility",
    id: PYTHON_COMPATIBILITY_ID,
    ecosystem: "runtime-support",
    description:
      "Documented Python runtime support boundaries from Django, Flask, FastAPI, NumPy and pandas release notes",
    async import(context): Promise<CompatibilityImporterOutput> {
      const selected = selection ?? (await readPythonCompatibilitySelection());
      const accessedAt = isoDate(context.now);
      const maxPythonExclusive = nextAfterKnownPython(selected.runtimeLines);
      const rows: CompatibilityRow[] = [];
      const notes: string[] = [];

      const django = await readSource(context, DJANGO_URL);
      if (django === undefined) notes.push("Django FAQ: HTTP 404; prior documented rows remain unchanged.");
      else {
        const parsed = parseDjangoPythonSupport(django, accessedAt);
        rows.push(...parsed.rows);
        notes.push(...parsed.notes);
      }

      const flask = await readSource(context, FLASK_URL);
      if (flask === undefined) notes.push("Flask changes: HTTP 404; prior documented rows remain unchanged.");
      else {
        const parsed = parseFlaskPythonSupport(flask, accessedAt, maxPythonExclusive);
        rows.push(...parsed.rows);
        notes.push(...parsed.notes);
      }

      const fastapi = await readSource(context, FASTAPI_URL);
      if (fastapi === undefined) notes.push("FastAPI release notes: HTTP 404; prior documented rows remain unchanged.");
      else {
        const parsed = parseFastapiPythonSupport(fastapi, accessedAt, maxPythonExclusive);
        rows.push(...parsed.rows);
        notes.push(...parsed.notes);
      }

      for (const version of NUMPY_NOTES) {
        const url = `https://numpy.org/doc/stable/release/${version}-notes.html`;
        const html = await readSource(context, url);
        if (html === undefined) {
          notes.push(`NumPy ${version}: HTTP 404; release row was not drafted.`);
          continue;
        }
        const parsed = parseNumpyPythonSupport(html, version, accessedAt);
        rows.push(...parsed.rows);
        notes.push(...parsed.notes);
      }

      const pandas23 = await readSource(context, PANDAS_23_URL);
      const pandas30 = await readSource(context, PANDAS_30_URL);
      if (pandas23 === undefined) notes.push("pandas 2.3.0: HTTP 404; release row was not drafted.");
      if (pandas30 === undefined) notes.push("pandas 3.0.0: HTTP 404; release row was not drafted.");
      if (pandas23 !== undefined && pandas30 !== undefined) {
        const parsed = parsePandasPythonSupport(pandas23, pandas30, accessedAt, maxPythonExclusive);
        rows.push(...parsed.rows);
        notes.push(...parsed.notes);
      }

      notes.push(...skipNote(selected));
      rows.sort(
        (left, right) =>
          left.subject.localeCompare(right.subject) ||
          left.subjectVers.localeCompare(right.subjectVers) ||
          left.requires[0]!.vers.localeCompare(right.requires[0]!.vers),
      );
      const table: CompatibilityTable = { $schema: SCHEMA, schemaVersion: "ebb.compat.v1", rows };
      return { table, notes };
    },
  };
}

function answerSummary(
  reader: ReturnType<typeof createCompatibilityReader>,
  subject: string,
  version: string,
  runtimeVersion: string,
  evidence: "documented" | "declared",
) {
  const result = reader.supports(subject, version, PYTHON, runtimeVersion, { evidence });
  const row = "row" in result ? result.row : undefined;
  return {
    status: result.status,
    reason:
      result.resolution?.reason ??
      (result.status === "unknown"
        ? "no applicable compatibility evidence"
        : `${evidence ?? "compatibility"} evidence answered the query`),
    ...(row
      ? {
          subjectVers: row.subjectVers,
          requires: row.requires,
          source: row.source,
          ...(row.note ? { note: row.note } : {}),
        }
      : {}),
  };
}

/** Compare documented-only and declared-only coverage per Python line, including prereleases and gaps. */
export function comparePythonCoverage(
  tables: readonly CompatibilityTable[],
  subject: string,
  version: string,
  runtimeVersions: readonly string[],
) {
  const reader = createCompatibilityReader(tables);
  return runtimeVersions.map((runtimeVersion) => {
    const documented = answerSummary(reader, subject, version, runtimeVersion, "documented");
    const declared = answerSummary(reader, subject, version, runtimeVersion, "declared");
    const conflict =
      documented.status !== "unknown" && declared.status !== "unknown" && documented.status !== declared.status;
    return {
      runtimeVersion,
      documented,
      declared,
      conflict,
      state: documented.status === "unknown" ? "unresolved" : conflict ? "conflict" : "verified",
    };
  });
}

export interface PythonCompatibilityBaseline {
  readonly schemaVersion: "ebb.python-compatibility.baseline.v1";
  readonly capturedAt: string;
  readonly selectionDigest: string;
  readonly previousTables: {
    readonly documented: { readonly path: string; readonly sha256: string };
    readonly declared: { readonly path: string; readonly sha256: string };
  };
  readonly inputDigest: string;
  readonly cursor: { readonly offset: number; readonly limit: number; readonly next: number | null };
  readonly eligibleKeys: readonly string[];
  readonly coveredKeys: readonly string[];
  readonly coverageDenominator: number;
  readonly coverageNumerator: number;
  readonly uniqueFacts: { readonly count: number; readonly keys: readonly string[] };
}

function factKeys(rows: readonly CompatibilityRow[], purls: ReadonlySet<string>): string[] {
  return [
    ...new Set(
      rows
        .filter((row) => purls.has(purlIdentity(row.subject)))
        .map((row) =>
          JSON.stringify({
            kind: row.kind,
            subject: purlIdentity(row.subject),
            subjectVers: row.subjectVers,
            requires: row.requires,
            source: row.source.url,
          }),
        ),
    ),
  ].sort();
}

function dayNumber(date: string): number {
  return Date.parse(`${date}T00:00:00Z`) / 86_400_000;
}

/** Build the checked-in coverage report from fixed selection, baseline and compatibility tables. */
export function pythonCompatibilityCoverageReport(input: {
  selection: PythonCompatibilitySelection;
  baseline: PythonCompatibilityBaseline;
  documented: CompatibilityTable;
  declared: CompatibilityTable;
  measuredAt: string;
}) {
  const { selection, baseline, documented, declared, measuredAt } = input;
  const documentReader = createCompatibilityReader([documented]);
  const declaredReader = createCompatibilityReader([declared]);
  const items = selection.keys.flatMap((key) =>
    selection.runtimeLines.map((runtimeLine) => {
      const cellKey = `${key.purl}@${key.latestStable}|${selection.runtime}@${runtimeLine}`;
      const documentedAnswer = answerSummary(documentReader, key.purl, key.latestStable, runtimeLine, "documented");
      const declaredAnswer = answerSummary(declaredReader, key.purl, key.latestStable, runtimeLine, "declared");
      const conflict =
        documentedAnswer.status !== "unknown" &&
        declaredAnswer.status !== "unknown" &&
        documentedAnswer.status !== declaredAnswer.status;
      return {
        key: cellKey,
        purl: key.purl,
        version: key.latestStable,
        runtime: selection.runtime,
        runtimeVersion: runtimeLine,
        documented: documentedAnswer,
        declared: declaredAnswer,
        state: documentedAnswer.status === "unknown" ? "unresolved" : conflict ? "conflict" : "verified",
      };
    }),
  );
  const covered = items.filter((item) => item.documented.status !== "unknown");
  const unresolved = items
    .filter((item) => item.state === "unresolved")
    .map((item) => ({ key: item.key, reason: item.documented.reason }));
  const conflicts = items
    .filter((item) => item.state === "conflict")
    .map((item) => ({
      key: item.key,
      documented: item.documented.status,
      declared: item.declared.status,
    }));
  const eligible = pythonCompatibilityEligibleKeys(selection);
  if (
    eligible.length !== baseline.coverageDenominator ||
    eligible.some((key, index) => key !== baseline.eligibleKeys[index])
  )
    throw new Error("The Python compatibility selection does not match its frozen baseline keys.");

  const purls = new Set(selection.keys.map(({ purl }) => purlIdentity(purl)));
  const facts = factKeys(documented.rows, purls);
  const rows = documented.rows.filter((row) => purls.has(purlIdentity(row.subject)));
  const sources = [
    ...new Map(
      rows.map((row) => [
        `${row.source.url}\n${row.source.accessedAt}`,
        {
          url: row.source.url,
          accessedAt: row.source.accessedAt,
          ageDays: Math.max(0, dayNumber(measuredAt) - dayNumber(row.source.accessedAt)),
        },
      ]),
    ).values(),
  ].sort((left, right) => left.url.localeCompare(right.url));
  const maxAgeDays = 30;
  const prereleaseRuntime = `${[...selection.runtimeLines].sort((left, right) => lineNumber(left) - lineNumber(right)).at(-1)}.0rc1`;
  const prerelease = selection.keys.map((key) => {
    const documentedAnswer = answerSummary(documentReader, key.purl, key.latestStable, prereleaseRuntime, "documented");
    const declaredAnswer = answerSummary(declaredReader, key.purl, key.latestStable, prereleaseRuntime, "declared");
    return { purl: key.purl, documented: documentedAnswer.status, declared: declaredAnswer.status };
  });

  return {
    schemaVersion: "ebb.python-compatibility.metrics.v1",
    measuredAt,
    commit: null,
    selection: {
      path: "tools/importers/selection/python-compatibility.json",
      query: selection.selectionQuery,
      cursor: selection.cursor,
      digest: selection.digest,
    },
    baseline: {
      path: "tests/importers/recordings/python-compatibility/baseline.json",
      inputDigest: baseline.inputDigest,
      previousTables: baseline.previousTables,
      denominator: baseline.coverageDenominator,
      covered: baseline.coverageNumerator,
    },
    coverage: {
      denominator: items.length,
      covered: covered.length,
      unresolved: unresolved.length,
      rate: covered.length / items.length,
      growth: covered.length - baseline.coverageNumerator,
      items,
    },
    uniqueVerifiedFacts: {
      count: covered.length,
      baseline: baseline.coverageNumerator,
      growth: covered.length - baseline.coverageNumerator,
    },
    inventory: {
      documentedRows: rows.length,
      baselineRows: baseline.uniqueFacts.count,
      growth: rows.length - baseline.uniqueFacts.count,
      uniqueFactSignatures: facts.length,
    },
    unresolved,
    conflicts,
    freshness: {
      measuredAt,
      maxAgeDays,
      stale: sources.filter(({ ageDays }) => ageDays > maxAgeDays).length,
      sources,
    },
    precision: {
      verified: covered.length,
      conflicts: conflicts.length,
      unresolved: unresolved.length,
      rate: covered.length ? (covered.length - conflicts.length) / covered.length : 0,
    },
    prerelease: {
      runtimeVersion: prereleaseRuntime,
      documentedUnknown: prerelease.filter(({ documented }) => documented === "unknown").length,
      declaredUnknown: prerelease.filter(({ declared }) => declared === "unknown").length,
      packages: prerelease,
    },
  };
}

export async function readPythonCompatibilityBaseline(
  path = "tests/importers/recordings/python-compatibility/baseline.json",
): Promise<PythonCompatibilityBaseline> {
  return JSON.parse(await readFile(path, "utf8")) as PythonCompatibilityBaseline;
}
