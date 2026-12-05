import { EbbError } from "../errors.js";
import { parsePurl, purlIdentity } from "../purl.js";
import { isIsoDate, SCHEMES_BY_PURL_TYPE } from "../registry.js";
import { parseVers, validateVersVersions, versContains, versionScheme, type VersRange } from "../vers.js";
import { type Declaration, declarationIssue, https, milestoneNames } from "./declaration.js";
import type { Issue } from "./issues.js";

/** Determine whether a VERS range covers an open interval immediately after the boundary. */
function coversAfter(range: VersRange, compare: (a: string, b: string) => number, boundary?: string): boolean {
  let covered: boolean | undefined;
  for (const { comparator, version } of range.constraints) {
    if (comparator === "=" || comparator === "!=") continue;
    const lower = comparator.startsWith(">");
    covered ??= !lower;
    if (boundary === undefined || compare(version, boundary) > 0) break;
    covered = lower;
  }
  return covered ?? range.constraints.every(({ comparator }) => comparator === "!=");
}

export function declarationRangesOverlap(first: VersRange, second: VersRange): boolean {
  const scheme = versionScheme(first.scheme);
  if (scheme !== versionScheme(second.scheme)) return false;
  const { compare } = scheme;
  // Coverage changes only at a constraint. Check the boundary itself and the open space after it.
  return (
    (coversAfter(first, compare) && coversAfter(second, compare)) ||
    [...first.constraints, ...second.constraints].some(
      ({ version }) =>
        (versContains(first, version) && versContains(second, version)) ||
        (coversAfter(first, compare, version) && coversAfter(second, compare, version)),
    )
  );
}

export function declarationSemantics(doc: Declaration): Issue[] {
  const issues: Issue[] = [];
  const add = (code: string, pointer: string, message: string) => issues.push(declarationIssue(code, pointer, message));
  let type: string | undefined;
  try {
    const component = parsePurl(doc.component);
    if (purlIdentity(component) !== doc.component) throw new EbbError("invalid-version", "noncanonical component");
    type = component.type;
  } catch {
    add("01", "/component", "use a canonical, unversioned PURL without qualifiers or subpath");
  }
  if (doc.policy && !https(doc.policy)) add("01", "/policy", "use an HTTPS URL without credentials");
  if (doc.cle && !https(doc.cle)) add("06", "/cle", "use an HTTPS URL without credentials");

  const preceding: { range: VersRange; index: number }[] = [];
  for (const [index, line] of (doc.lines ?? []).entries()) {
    const path = `/lines/${index}`;
    let range: VersRange | undefined;
    try {
      const parsed = parseVers(line.versions);
      validateVersVersions(parsed);
      const allowed = type && Object.hasOwn(SCHEMES_BY_PURL_TYPE, type) ? SCHEMES_BY_PURL_TYPE[type] : undefined;
      if (allowed && !allowed.includes(parsed.scheme))
        throw new EbbError("invalid-version", `use ${allowed.join(" or ")} for pkg:${type}`);
      range = parsed;
    } catch (error) {
      add("02", `${path}/versions`, (error as Error).message);
    }
    if (range) {
      const scheme = versionScheme(range.scheme);
      for (const prior of preceding) {
        if (versionScheme(prior.range.scheme) !== scheme) {
          add("02", `${path}/versions`, "use the same version ordering for every line");
          break;
        }
        if (declarationRangesOverlap(prior.range, range)) {
          add("02", `${path}/versions`, `version range overlaps line ${prior.index + 1}`);
          break;
        }
      }
      preceding.push({ range, index });
      if (line.released) {
        try {
          scheme.compare(line.released.version, line.released.version);
          if (!versContains(range, line.released.version)) throw new EbbError("invalid-version", "outside range");
        } catch {
          add("02", `${path}/released/version`, "use a released version within this line's range");
        }
      }
    }

    let previous: string | undefined;
    if (line.released) {
      if (!isIsoDate(line.released.date)) add("02", `${path}/released/date`, "use a real UTC calendar date");
      else previous = line.released.date;
    }
    for (const key of milestoneNames) {
      const milestone = line[key];
      if (milestone === undefined) continue;
      const date = typeof milestone === "string" ? milestone : milestone.date;
      const pointer = `${path}/${key}${typeof milestone === "string" ? "" : "/date"}`;
      if (!isIsoDate(date)) {
        add("02", pointer, "use a real UTC calendar date");
        continue;
      }
      if (previous && date < previous) add("02", pointer, `must be on or after the preceding milestone (${previous})`);
      else previous = date;
    }
  }
  return issues;
}
