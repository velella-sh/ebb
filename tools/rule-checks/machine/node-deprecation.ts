// A Node.js symbol deprecation is proven by the History table of its DEP entry. The release index tells which
// entries are backports: a release made after the next major line shipped is not inherited by that line.
import type { RegistryV2Rule } from "../../../src/registry.js";
import { versionScheme } from "../../../src/vers.js";

const DOC = "https://nodejs.org/api/deprecations.html";
const RELEASES = "https://nodejs.org/download/release/index.json";

const text = (html: string) => {
  let sanitized = html;
  let previous: string;
  do {
    previous = sanitized;
    sanitized = sanitized.replace(/<[^>]*>?/gu, "");
  } while (sanitized !== previous);
  return sanitized.replace(/\s+/gu, " ").trim();
};

/** The range the History rows support, or undefined when they cannot settle it. */
function historyRange(versions: string[], dates: ReadonlyMap<string, string>): string | undefined {
  const { compare } = versionScheme("semver");
  const major = (version: string) => Number(version.split(".")[0]);
  const first = [...versions]
    .sort(compare)
    .filter((version, index, all) => index === 0 || major(version) !== major(all[index - 1]!));
  const constraints = [`>=${first[0]}`];
  for (const [index, version] of first.entries()) {
    const date = dates.get(version);
    if (!date) return;
    const boundary = `${major(version) + 1}.0.0`;
    const released = dates.get(boundary);
    if (!released || date < released) break; // Later lines inherit it.
    const next = first[index + 1];
    if (!next) return; // A backport with nothing newer leaves the later lines unknown.
    if (next !== boundary) constraints.push(`<${boundary}`, `>=${next}`);
  }
  return `vers:semver/${constraints.join("|")}`;
}

function section(rule: RegistryV2Rule, captures: ReadonlyMap<string, { body: string }>) {
  if (rule.purl !== "pkg:github/nodejs/node" || rule.event !== "deprecated") return;
  if (rule.releaseLineDeadlines || rule.usageScope) return;
  const symbols = (rule.usage ?? []).flatMap((matcher) =>
    matcher.kind === "symbol" ? [[matcher.module, matcher.symbol].filter(Boolean).join(".")] : [],
  );
  const read = (url: string) => {
    const source = rule.sources.find((item) => item.url === url);
    return source && captures.get(source.archiveUrl ?? url)?.body;
  };
  const id = rule.sources.flatMap(({ title }) => /\bDEP\d{4}\b/u.exec(title) ?? [])[0];
  const page = read(DOC);
  const index = read(RELEASES);
  if (!symbols.length || !id || !page || !index) return;
  const found = new RegExp(`<h4>${id}: ([\\s\\S]*?)<span>([\\s\\S]*?)</section>`, "u").exec(page);
  if (!found || !symbols.every((symbol) => text(found[1]!).includes(symbol))) return;
  return { id, body: found[2]!, index };
}

export function nodeDeprecationClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, { body: string }>) {
  const entry = section(rule, captures);
  if (!entry) return;
  const rows = [...entry.body.matchAll(/<tr><td>(v\d[^<]*)<td>([\s\S]*?)(?=<tr>|<\/table>)/gu)].map((row) => ({
    versions: [...row[1]!.matchAll(/v(\d+\.\d+\.\d+)/gu)].map((match) => match[1]!),
    change: text(row[2]!),
  }));
  // An End-of-Life row is a removal, which a deprecation rule cannot describe.
  if (rows.some(({ change }) => /end-of-life/iu.test(change))) return;
  const deprecations = rows.filter(({ change }) => /deprecation/iu.test(change));
  if (!deprecations.length) return;
  const releases = JSON.parse(entry.index) as {
    version: string;
    date: string;
  }[];
  const dates = new Map(releases.map(({ version, date }) => [version.slice(1), date]));
  const versions = deprecations.flatMap((row) => row.versions);
  const range = historyRange(versions, dates);
  if (range !== rule.vers) return;
  const history = deprecations.map(({ versions, change }) => `${versions.join(", ")}: ${change}`).join(" ");
  // A deadline is the day a release line first shipped with the deprecation.
  const date = versions.some((version) => version.endsWith(".0.0") && dates.get(version) === rule.deadline);
  return { location: `${DOC}: ${entry.id} ${history}`, date, authoritative: true };
}

/** The successor is documented when the same DEP entry names it. */
export function nodeDeprecationNames(
  rule: RegistryV2Rule,
  purl: string,
  captures: ReadonlyMap<string, { body: string }>,
): boolean {
  const entry = section(rule, captures);
  const target = rule.replacements?.find((item) => item.purl === purl);
  return !!entry && !!target?.name && text(entry.body).includes(target.name);
}
