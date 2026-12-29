import type { RangeStatus } from "./check-core.js";
import type { RegistryV2Rule } from "./registry.js";
import {
  parseVersLenient,
  VersError,
  type VersRange,
  validateVersVersions,
  versContains,
  versionScheme,
} from "./vers.js";
import { getCompiledVers } from "./vers/compile.js";
import { coversAfter } from "./vers/covers.js";
import { semverRelease } from "./vers/semver.js";

/** Schemes whose versions keep `+`, `~`, and epochs that {@link normalizeVersionInput} would remove. */
const RAW_VERSION_SCHEMES: ReadonlySet<string> = new Set(["pypi", "deb", "rpm", "apk", "lexicographic"]);

function trimVersionPrefix(version: string): string {
  return version.trim().replace(/^[vV]/, "");
}

/**
 * Trims whitespace, drops a leading `v`, and strips build metadata (`+…`)
 * so common spellings compare the same. Does not change `versContains`.
 */
export function normalizeVersionInput(version: string): string {
  const value = trimVersionPrefix(version);
  const plus = value.indexOf("+");
  return plus === -1 ? value : value.slice(0, plus);
}

/** @internal */
export function ruleVersionText(scheme: string, version: string, normalizedVersion: string): string {
  if (scheme === "maven") return trimVersionPrefix(version);
  return RAW_VERSION_SCHEMES.has(scheme) ? version : normalizedVersion;
}

/** @internal Match with the rule's scheme, retaining significant PEP 440 local labels and distro revisions. */
export function ruleMatchesVersion(rule: RegistryV2Rule, version: string, normalizedVersion: string): boolean {
  const range = getCompiledVers(rule);
  return versContains(range, ruleVersionText(range.scheme, version, normalizedVersion));
}

/**
 * Splits the version line at every constraint of `bounds` into points and the open gaps between them.
 * Membership in any of the ranges is constant inside each cell. Returns one `contains` test per cell of `declared`.
 * @internal
 */
export function rangeCells(declared: VersRange, bounds: readonly VersRange[]) {
  const { compare } = versionScheme(declared.scheme);
  const boundaries = bounds.flatMap((range) => range.constraints.map(({ version }) => version));
  // npm picks a prerelease only when the declared range names a prerelease of the same major.minor.patch.
  // shortcut: judged over the whole range, not per `||` set, which VERS does not keep.
  const npm = declared.scheme.toLowerCase() === "npm";
  const named = new Set(
    npm
      ? declared.constraints.map(({ version }) => semverRelease(version)).flatMap((v) => (v.pre ? v.release : []))
      : [],
  );
  const point = (boundary: string) => {
    if (!npm) return true;
    const { pre, release } = semverRelease(boundary);
    return !pre || named.has(release);
  };
  const gap = (boundary: string) => {
    if (!npm) return true;
    const { next } = semverRelease(boundary);
    const stable = !boundaries.some((other) => compare(other, boundary) > 0 && compare(other, next) <= 0);
    return stable || named.has(next);
  };
  return [
    (range: VersRange) => coversAfter(range, compare),
    ...boundaries.flatMap((boundary) => [
      ...(point(boundary) ? [(range: VersRange) => versContains(range, boundary)] : []),
      ...(gap(boundary) ? [(range: VersRange) => coversAfter(range, compare, boundary)] : []),
    ]),
  ].filter((contains) => contains(declared));
}

/**
 * Whether one rule covers a version, normalised as `check` does. Reads no data, so it also judges a rule
 * that only names symbol usage, and it cannot map a commit SHA to its release.
 * @throws VersError for an empty or invalid version, or a GitHub commit SHA.
 */
export function ruleCovers(rule: Pick<RegistryV2Rule, "purl" | "vers">, version: string): boolean {
  const normalised = normalizeVersionInput(version);
  if (!normalised) throw new VersError(`Invalid version "${version}".`);
  // Not `parsePurl`: it would more than triple what this module adds to a bundle.
  if (/^[0-9a-f]{40}$/i.test(normalised) && /^pkg:(github|githubactions)\//i.test(rule.purl)) {
    throw new VersError(`Resolve commit SHA "${normalised}" to a release version first.`);
  }
  return ruleMatchesVersion(rule as RegistryV2Rule, version, normalised);
}

/**
 * How much of a declared VERS range one rule covers, with the answers `checkRange` gives for that rule alone:
 * `affected` is all of it, `partly-affected` some, `unaffected` none, and `no-data` means the rule orders
 * versions differently from the range. It reads no data, so no vendor support statement is applied.
 * @throws VersError for an invalid range.
 */
export function ruleCoversRange(rule: Pick<RegistryV2Rule, "vers">, range: string): RangeStatus {
  const declared = parseVersLenient(range);
  validateVersVersions(declared);
  const compiled = getCompiledVers(rule as RegistryV2Rule);
  const comparable = compiled.all || versionScheme(compiled.scheme) === versionScheme(declared.scheme);
  if (!comparable) return "no-data";
  const covered = rangeCells(declared, [declared, compiled]).map((contains) => contains(compiled));
  if (!covered.includes(true)) return "unaffected";
  return covered.every(Boolean) ? "affected" : "partly-affected";
}
