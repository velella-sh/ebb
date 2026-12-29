import { required } from "../required.js";
import type { VersionScheme } from "../vers.js";
import { VersError } from "./errors.js";

// PEP 440 version pattern, as used by the reference `packaging` implementation.
const PATTERN = new RegExp(
  "^\\s*v?" +
    "(?:(?<epoch>[0-9]+)!)?" +
    "(?<release>[0-9]+(?:\\.[0-9]+)*)" +
    "(?<pre>[-_.]?(?<preL>alpha|a|beta|b|preview|pre|c|rc)[-_.]?(?<preN>[0-9]+)?)?" +
    "(?<post>(?:-(?<postN1>[0-9]+))|(?:[-_.]?(?<postL>post|rev|r)[-_.]?(?<postN2>[0-9]+)?))?" +
    "(?<dev>[-_.]?(?<devL>dev)[-_.]?(?<devN>[0-9]+)?)?" +
    "(?:\\+(?<local>[a-z0-9]+(?:[-_.][a-z0-9]+)*))?\\s*$",
  "i",
);

const NEGATIVE = Number.NEGATIVE_INFINITY;
const POSITIVE = Number.POSITIVE_INFINITY;

type LocalSegment = number | string;

interface Key {
  epoch: number;
  /** Release segments as written, before trailing zeros are dropped. */
  written: number[];
  release: number[];
  pre: [number, number] | number;
  post: number;
  dev: number;
  local: LocalSegment[] | null;
  isPre: boolean;
  isPost: boolean;
}

const PRE_ORDER: Record<string, number> = { a: 0, b: 1, rc: 2 };

function normalizePre(letter: string): string {
  const lower = letter.toLowerCase();
  if (lower === "alpha") return "a";
  if (lower === "beta") return "b";
  if (["c", "pre", "preview"].includes(lower)) return "rc";
  return lower;
}

function key(value: string): Key {
  const match = PATTERN.exec(value);
  const groups = match?.groups;
  if (!groups) throw new VersError(`Invalid PEP 440 version "${value}".`);

  const written = required(groups.release, "the release").split(".").map(Number);
  const release = [...written];
  while (release.length > 1 && release[release.length - 1] === 0) release.pop();

  const hasPre = groups.preL !== undefined;
  const hasPost = groups.post !== undefined;
  const hasDev = groups.devL !== undefined;
  const pre: Key["pre"] = hasPre
    ? [required(PRE_ORDER[normalizePre(required(groups.preL, "pre letter"))], "the pre"), Number(groups.preN ?? 0)]
    : !hasPost && hasDev
      ? NEGATIVE
      : POSITIVE;
  const post = hasPost ? Number(groups.postN1 ?? groups.postN2 ?? 0) : NEGATIVE;
  const dev = hasDev ? Number(groups.devN ?? 0) : POSITIVE;
  const local = groups.local
    ? groups.local
        .toLowerCase()
        .split(/[-_.]/)
        .map((segment) => (/^[0-9]+$/.test(segment) ? Number(segment) : segment))
    : null;

  const epoch = Number(groups.epoch ?? 0);

  return { epoch, written, release, pre, post, dev, local, isPre: hasPre || hasDev, isPost: hasPost };
}

function compareNumbers(left: number, right: number): number {
  return left === right ? 0 : left < right ? -1 : 1;
}

function compareRelease(left: number[], right: number[]): number {
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const difference = compareNumbers(left[index] ?? 0, right[index] ?? 0);
    if (difference !== 0) return difference;
  }
  return 0;
}

function comparePre(left: Key["pre"], right: Key["pre"]): number {
  if (typeof left === "number" || typeof right === "number") {
    const a = typeof left === "number" ? left : 0;
    const b = typeof right === "number" ? right : 0;
    return compareNumbers(a, b);
  }
  return compareNumbers(left[0], right[0]) || compareNumbers(left[1], right[1]);
}

// Numeric segments sort after alphanumeric ones; two alphanumeric segments compare as strings.
function compareLocalSegment(a: LocalSegment, b: LocalSegment): number {
  if (typeof a === "number" && typeof b === "number") return compareNumbers(a, b);
  if (typeof a === "number") return 1;
  if (typeof b === "number") return -1;
  return a === b ? 0 : a < b ? -1 : 1;
}

// Local versions: an absent label sorts first, and a label that runs out before the other sorts first.
function compareLocal(left: LocalSegment[] | null, right: LocalSegment[] | null): number {
  if (left === null || right === null) return left === right ? 0 : left === null ? -1 : 1;
  for (let index = 0; index < Math.max(left.length, right.length); index++) {
    const a = left[index];
    const b = right[index];
    if (a === undefined || b === undefined) return a === b ? 0 : a === undefined ? -1 : 1;
    const difference = compareLocalSegment(a, b);
    if (difference !== 0) return difference;
  }
  return 0;
}

function compareKeys(a: Key, b: Key): number {
  return (
    compareNumbers(a.epoch, b.epoch) ||
    compareRelease(a.release, b.release) ||
    comparePre(a.pre, b.pre) ||
    compareNumbers(a.post, b.post) ||
    compareNumbers(a.dev, b.dev) ||
    compareLocal(a.local, b.local)
  );
}

/**
 * PEP 440 ordering for Python packages and runtimes.
 * @deprecated Internal comparator; use `@velella/ebb` for lifecycle checks or `pep440Matches` for specifiers.
 */
export const pep440Scheme: VersionScheme = {
  names: ["pypi"],
  compare(left, right) {
    return compareKeys(key(left), key(right));
  },
};

const RELEASE = "v?(?:[0-9]+!)?[0-9]+(?:\\.[0-9]+)*";
// Applied to trimmed text: a lazy operand followed by `\s*$` backtracks quadratically.
const SPECIFIER = /^(===|~=|==|!=|<=|>=|<|>)\s*(\S.*)$/s;
const WILDCARD = new RegExp(`^${RELEASE}\\.\\*$`, "i");

type Operator = "===" | "~=" | "==" | "!=" | "<=" | ">=" | "<" | ">";

interface Specifier {
  operator: Operator;
  /** The operand as written, without a trailing `.*`. */
  operand: string;
  wildcard: boolean;
}

function parseSpecifier(text: string): Specifier {
  const invalid = () => new VersError(`Invalid PEP 440 specifier "${text.trim()}".`);
  const match = SPECIFIER.exec(text.trim());
  if (!match) throw invalid();
  const operator = match[1] as Operator;
  const operand = match[2]!;
  if (operator === "===") return { operator, operand, wildcard: false };
  const equality = operator === "==" || operator === "!=";
  if (equality && WILDCARD.test(operand)) return { operator, operand: operand.slice(0, -2), wildcard: true };
  const parsed = PATTERN.exec(operand)?.groups;
  const allowed = parsed !== undefined && (equality || parsed.local === undefined);
  if (!allowed || (operator === "~=" && key(operand).written.length < 2)) throw invalid();
  return { operator, operand, wildcard: false };
}

function withoutLocal(value: Key): Key {
  return { ...value, local: null };
}

function sameBase(left: Key, right: Key): boolean {
  return left.epoch === right.epoch && compareRelease(left.release, right.release) === 0;
}

function samePre(left: Key, right: Key): boolean {
  return comparePre(left.pre, right.pre) === 0;
}

function prefixMatches(candidate: Key, prefix: Key): boolean {
  if (candidate.epoch !== prefix.epoch) return false;
  return prefix.written.every((segment, index) => (candidate.written[index] ?? 0) === segment);
}

// `<V` does not admit the pre-releases of a final V, nor the development releases of a post-release V.
function inLowerExclusion(candidate: Key, operand: Key): boolean {
  if (operand.isPre || !sameBase(candidate, operand)) return false;
  return (
    !operand.isPost || (samePre(candidate, operand) && candidate.post === operand.post && candidate.dev !== POSITIVE)
  );
}

// `>V` does not admit the post-releases or local versions of a V that is not itself a post or development release,
// and never a local version of V.
function inUpperExclusion(candidate: Key, operand: Key): boolean {
  if (candidate.local !== null && compareKeys(withoutLocal(candidate), operand) === 0) return true;
  return !operand.isPost && operand.dev === POSITIVE && sameBase(candidate, operand) && samePre(candidate, operand);
}

function satisfies(candidate: Key, spec: Specifier): boolean {
  const operand = key(spec.operand);
  if (spec.wildcard) return prefixMatches(candidate, operand) === (spec.operator === "==");
  const equal = compareKeys(operand.local ? candidate : withoutLocal(candidate), operand) === 0;
  switch (spec.operator) {
    case "==":
      return equal;
    case "!=":
      return !equal;
    case "<=":
      return compareKeys(withoutLocal(candidate), operand) <= 0;
    case ">=":
      return compareKeys(withoutLocal(candidate), operand) >= 0;
    case "<":
      return compareKeys(candidate, operand) < 0 && !inLowerExclusion(candidate, operand);
    case ">":
      return compareKeys(candidate, operand) > 0 && !inUpperExclusion(candidate, operand);
    default: {
      // "~=": at least the operand, within the same prefix after dropping its last release segment.
      const prefix = { ...operand, written: operand.written.slice(0, -1) };
      return compareKeys(withoutLocal(candidate), operand) >= 0 && prefixMatches(candidate, prefix);
    }
  }
}

/** @internal The resolver prefers final releases unless a specifier opts into prereleases. */
export function pep440Prerelease(version: string): boolean {
  return key(version).isPre;
}

function parseSpecifiers(specifier: string) {
  return specifier
    .split(",")
    .filter((part) => part.trim() !== "")
    .map(parseSpecifier);
}

function matchesSpecifiers(version: string, specs: readonly Specifier[]): boolean {
  let candidate: Key | null = null;
  try {
    candidate = key(version);
  } catch {
    // Only arbitrary equality can match a string that is not a version.
  }
  return specs.every((spec) =>
    spec.operator === "==="
      ? version.toLowerCase() === spec.operand.toLowerCase()
      : candidate !== null && satisfies(candidate, spec),
  );
}

/** @internal Compile the bounds once for a dependency catalog. */
export function compilePep440(specifier: string) {
  const specs = parseSpecifiers(specifier);
  return {
    prereleases: specs.some(
      (spec) =>
        spec.operator !== "!=" && !spec.wildcard && PATTERN.test(spec.operand) && pep440Prerelease(spec.operand),
    ),
    match: (version: string) => matchesSpecifiers(version, specs),
  };
}

/**
 * Whether a version satisfies a PEP 440 version specifier set, with the semantics of the Python `packaging`
 * library: `~=`, `==` and `!=` (with `.*` prefixes), `<=`, `>=`, `<`, `>` and `===`, joined by commas.
 * Whitespace around operators and commas is ignored and an empty set accepts every version.
 * A pre-release or development release is judged by the same bounds as any other version, except that `<` does
 * not admit a pre-release of its own bound and `>` does not admit a post-release or local version of its own bound.
 * @param version A PEP 440 version such as `1.4.2`, `2!1.0rc1` or `1.0+local`. A string that is not a valid
 * version matches no specifier except `===` with the same text, as in `packaging`.
 * @param specifier A comma-separated specifier set such as `>=1.2,<2.0,!=1.5.*`.
 * @returns `true` when the version satisfies every specifier.
 * @throws {VersError} A specifier is not valid PEP 440. The specifier set is checked before the version.
 */
export function pep440Matches(version: string, specifier: string): boolean {
  return matchesSpecifiers(version, parseSpecifiers(specifier));
}
