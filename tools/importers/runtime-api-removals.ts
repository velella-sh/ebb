/**
 * Evidence gate for removed Node.js, Python and Java APIs: the selection file names the official statements, and a
 * rule passes only while the cited captures still carry them.
 *
 *   node dist/tools/importers/runtime-api-removals.js   record the pinned sources as gate evidence
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { isDeepStrictEqual } from "node:util";
import type { RegistryV2Rule } from "../../src/registry.js";
import { isoDate } from "./canonical.js";
import { liveContext } from "./kit/http.js";

export const SELECTION_PATH = "tools/importers/selection/runtime-api-removals.json";

export interface RuntimeSelection {
  schemaVersion: "ebb.runtime-api-removals.selection.v1";
  /** Cited pages. `archiveUrl` equals `url` for a file pinned to a commit. */
  sources: Record<string, { title: string; url: string; archiveUrl: string; date: string }>;
  releases: {
    id: string;
    vers: string;
    deadline: string;
    source: string;
    /** `### DEP0000` for Node.js, the release for a Java guide; Python reads every "Removed" section. */
    section?: string;
    /** Every API name the rule matches, with the statement that removes it. */
    quotes: Record<string, string>;
    /** Parameters the release removes from a function that stays. */
    parameters?: string[];
    dateSource: string;
    /** The line that dates the release. */
    dateStatement: string;
  }[];
}

const flat = (text: string) => text.replace(/\s+/gu, " ");
/** A page as its reader sees it: the Java pages are HTML. */
const prose = (body: string) => flat(body.replace(/<[^>]*>/gu, " "));

/** The text under every reStructuredText heading that says "Removed", including its subsections. */
export function removedSections(rst: string): string {
  const lines = rst.split("\n");
  const levels: string[] = [];
  const kept: string[] = [];
  let inside: number | undefined;
  for (const [index, line] of lines.entries()) {
    const mark = /^([=\-~^*"'#+])\1{2,}\s*$/u.exec(lines[index + 1] ?? "")?.[1];
    if (mark && line.trim()) {
      if (!levels.includes(mark)) levels.push(mark);
      const level = levels.indexOf(mark);
      if (inside !== undefined && level <= inside) inside = undefined;
      if (inside === undefined && /remov/iu.test(line)) inside = level;
    }
    if (inside !== undefined) kept.push(line);
  }
  return kept.join("\n");
}

/** The part of a page where a name counts as removed, or "" when the page does not say so. */
function removalText(body: string, url: string, section: string | undefined): string {
  if (url.endsWith(".rst")) return removedSections(body);
  if (url.endsWith("/deprecations.md")) {
    const start = body.indexOf(`\n${section}: `);
    if (start < 0) return "";
    const end = body.indexOf("\n### ", start + 1);
    const entry = body.slice(start, end < 0 ? undefined : end);
    return entry.includes("Type: End-of-Life") ? entry : "";
  }
  // A Java removal guide has one heading per release; a JEP has one list of what it removes.
  const text = prose(body);
  const start = text.lastIndexOf(section!);
  if (start < 0) return "";
  const end = text.indexOf("APIs Removed in ", start + section!.length);
  return text.slice(start, end < 0 ? undefined : end);
}

/** Why the captures do not support the release, or undefined when they do. */
export function refusal(
  selection: RuntimeSelection,
  release: RuntimeSelection["releases"][number],
  bodies: ReadonlyMap<string, string>,
): string | undefined {
  const source = selection.sources[release.source]!;
  const dated = bodies.get(selection.sources[release.dateSource]!.url);
  const body = bodies.get(source.url);
  if (body === undefined || dated === undefined) return "missing response";
  const text = flat(removalText(body, source.url, release.section));
  for (const [name, quote] of Object.entries(release.quotes))
    if (!quote.includes(name.split(".").at(-1)!) || !text.includes(flat(quote))) return `no removal of ${name}`;
  const unnamed = release.parameters?.find((parameter) => !text.includes(parameter));
  if (unnamed) return `no removal of the ${unnamed} parameter`;
  if (!prose(dated).includes(prose(release.dateStatement))) return "undated release";
  if (!release.dateStatement.replaceAll("/", "-").includes(release.deadline)) return "another release day";
  const dateUrl = selection.sources[release.dateSource]!.url;
  for (const [, version] of release.vers.matchAll(/>=([\d.]+)/gu)) {
    const major = version!.split(".")[0]!;
    if (source.url.endsWith("/deprecations.md") && !text.includes(`v${version}`)) return `not removed in ${version}`;
    if (source.url.endsWith(".rst") && !source.url.endsWith(`/${version}.rst`)) return `not the ${version} notes`;
    if (release.id.startsWith("java.")) {
      // OpenJDK serves releases before 10 at /projects/jdk9/.
      if (!new RegExp(`/jdk/?${major}/$`, "u").test(dateUrl)) return `not the JDK ${major} schedule`;
      const named = source.url.includes("/jeps/")
        ? prose(body).includes(`Release ${major} `)
        : release.section!.endsWith(` ${major}`);
      if (!named) return `not removed in JDK ${major}`;
    }
  }
  return undefined;
}

/** The names a statement may use for one matcher; a removed parameter may be announced for its whole module. */
function namesOf(matcher: NonNullable<RegistryV2Rule["usage"]>[number]): string[] {
  if (matcher.kind === "import") return [matcher.module.replace(/^node:/u, "")];
  if (matcher.kind === "call") return matcher.targets;
  if (matcher.kind === "config-key") return [matcher.key];
  return matcher.option && matcher.module ? [matcher.symbol, matcher.module] : [matcher.symbol];
}

/** Every matcher has a statement, every statement has a matcher, and every removed parameter is named. */
function covers(release: RuntimeSelection["releases"][number], rule: RegistryV2Rule): boolean {
  const usage = rule.usage ?? [];
  const quoted = Object.keys(release.quotes);
  const options = new Set(usage.flatMap((matcher) => (matcher.kind === "symbol" && matcher.option) || []));
  return (
    usage.every((matcher) => namesOf(matcher).some((name) => quoted.includes(name))) &&
    quoted.every((name) => usage.some((matcher) => namesOf(matcher).includes(name))) &&
    isDeepStrictEqual(options, new Set(release.parameters ?? []))
  );
}

let pinned: RuntimeSelection | undefined;
export function runtimeApiClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, { body: string }>) {
  if (rule.usageScope !== "source" || rule.event !== "removed" || rule.releaseLineDeadlines) return;
  pinned ??= JSON.parse(
    readFileSync(new URL(`../../../${SELECTION_PATH}`, import.meta.url), "utf8"),
  ) as RuntimeSelection;
  const release = pinned.releases.find(({ id }) => id === rule.id);
  if (!release) return;
  if (rule.vers !== release.vers || rule.deadline !== release.deadline) return;
  if (!covers(release, rule)) return;
  const cited = [release.source, release.dateSource].map((key) => pinned!.sources[key]!.url);
  if (!cited.every((url) => rule.sources.some((source) => source.url === url))) return;
  if (refusal(pinned, release, new Map([...captures].map(([url, { body }]) => [url, body])))) return;
  return {
    location: `${cited[0]}: ${[...new Set(Object.values(release.quotes))].join(" ")}`,
    date: true,
    authoritative: true,
  };
}

/** Keep every pinned source, and its archive, as gate evidence. */
async function main() {
  const selection = JSON.parse(readFileSync(SELECTION_PATH, "utf8")) as RuntimeSelection;
  const live = liveContext();
  const { readGateEvidence, saveGateEvidence } = await import("../rule-checks/machine/recording.js");
  const evidence = await readGateEvidence(".");
  const known = new Set(evidence.captures.map(({ url }) => url));
  for (const url of new Set(Object.values(selection.sources).flatMap((item) => [item.url, item.archiveUrl]))) {
    if (known.has(url)) continue;
    const body = await live.fetchText(url);
    const sha256 = createHash("sha256").update(body).digest("hex");
    evidence.captures.push({ url, sha256, at: isoDate(live.now), body });
  }
  await saveGateEvidence(".", evidence);
  const bodies = new Map(evidence.captures.map(({ url, body }) => [url, body]));
  const refused = selection.releases.flatMap((release) => {
    const reason = refusal(selection, release, bodies);
    return reason ? [`${release.id}: ${reason}`] : [];
  });
  if (refused.length) throw new Error(refused.join("\n"));
  console.log(`${selection.releases.length} runtime API removals verified.`);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
