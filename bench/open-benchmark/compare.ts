// The measures of docs/open-benchmark.md: what each tool says about the same components. No I/O.
import { parse } from "yaml";
import { normalizePurl, parsePurl, purlIdentity } from "../../src/purl.js";

export const TOOLS = ["ebb", "endoflife.date", "trivy", "grype"] as const;
export type Tool = (typeof TOOLS)[number];

export interface Component {
  /** Versionless Package URL. */
  purl: string;
  version: string;
}
export interface Answer {
  hasData: boolean;
  ended: boolean;
  deprecated: boolean;
  lineState?: "active" | "quiet" | "superseded";
}
export const nothing: Answer = { hasData: false, ended: false, deprecated: false };

const identity = (purl: string) => purlIdentity(parsePurl(normalizePurl(purl)));
const label = ({ purl, version }: Component) => `${purl}@${version}`;

interface Entry {
  purl?: string;
  version?: string;
  components?: Entry[];
}
const entries = (list: Entry[] = []): Entry[] => list.flatMap((entry) => [entry, ...entries(entry.components)]);

/**
 * The unique versioned components of one CycloneDX SBOM, and how many entries have no usable identity.
 * Ebb's own reader starts at CycloneDX 1.3 and most of the pinned files are 1.2, so every tool is compared
 * on this list.
 */
export function components(sbom: unknown): { components: Component[]; unidentified: number } {
  const found = new Map<string, Component>();
  let unidentified = 0;
  for (const entry of entries((sbom as { components?: Entry[] }).components)) {
    try {
      const parsed = parsePurl(normalizePurl(entry.purl!));
      const version = parsed.version ?? entry.version;
      if (!version) throw new Error("no version");
      const component = { purl: purlIdentity(parsed), version };
      found.set(label(component), component);
    } catch {
      unidentified++;
    }
  }
  return { components: [...found.values()].sort((a, b) => (label(a) < label(b) ? -1 : 1)), unidentified };
}

export type Cycles = Map<string, { cycle: string; eol: unknown }[]>;

/** Index endoflife.date product pages by the identity of their `purl` identifiers. */
export function endOfLifeCycles(pages: Iterable<string>): Cycles {
  const index: Cycles = new Map();
  for (const page of pages) {
    const data = parse(page.split(/^---$/mu)[1] ?? "") as {
      identifiers?: { purl?: string }[];
      releases?: { releaseCycle: unknown; eol?: unknown }[];
    } | null;
    for (const { purl } of data?.identifiers ?? []) {
      if (!purl) continue;
      let key: string;
      try {
        key = identity(purl);
      } catch {
        continue; // An identifier that is no Package URL matches nothing.
      }
      const cycles = (data!.releases ?? []).map((r) => ({ cycle: String(r.releaseCycle), eol: r.eol }));
      index.set(key, [...(index.get(key) ?? []), ...cycles]);
    }
  }
  return index;
}

export function endOfLifeAnswer(index: Cycles, { purl, version }: Component, asOf: string): Answer {
  const plain = version.replace(/^v(?=\d)/u, "");
  const match = (index.get(purl) ?? [])
    .filter(({ cycle }) => plain === cycle || plain.startsWith(`${cycle}.`))
    .sort((a, b) => b.cycle.length - a.cycle.length)[0];
  if (!match) return nothing;
  const ended = match.eol === true || (typeof match.eol === "string" && match.eol <= asOf);
  return { hasData: true, ended, deprecated: false };
}

export interface Row {
  component: Component;
  answers: Record<Tool, Answer>;
}

export function tally(rows: readonly Row[], tool: Tool) {
  const answers = rows.map((row) => row.answers[tool]);
  const count = (keep: (answer: Answer) => boolean) => answers.filter(keep).length;
  return {
    hasData: count((a) => a.hasData),
    ended: count((a) => a.ended),
    deprecated: count((a) => a.deprecated),
    active: count((a) => a.lineState === "active"),
    quiet: count((a) => a.lineState === "quiet"),
    superseded: count((a) => a.lineState === "superseded"),
  };
}

const unique = (rows: readonly Row[]) => [...new Set(rows.map((row) => label(row.component)))].sort();

/** Where Ebb is weaker, and where it says more, component by component. */
export function disagreements(rows: readonly Row[]) {
  const others = TOOLS.filter((tool) => tool !== "ebb");
  const elsewhere = (row: Row, key: "ended" | "hasData") => others.some((tool) => row.answers[tool][key]);
  const without = rows.filter((row) => !row.answers.ebb.lineState);
  const types = [...new Set(without.map((row) => row.component.purl.slice(4, row.component.purl.indexOf("/"))))];
  return {
    endedElsewhereNotEbb: unique(rows.filter((row) => !row.answers.ebb.ended && elsewhere(row, "ended"))),
    dataElsewhereNotEbb: unique(rows.filter((row) => !row.answers.ebb.hasData && elsewhere(row, "hasData"))),
    endedOnlyEbb: unique(rows.filter((row) => row.answers.ebb.ended && !elsewhere(row, "ended"))),
    withoutLineState: Object.fromEntries(
      types.sort().map((type) => [type, unique(without.filter((r) => r.component.purl.startsWith(`pkg:${type}/`))).length]),
    ),
  };
}
