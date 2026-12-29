import { compareStrictSemver, isValidStrictSemver } from "../vers/semver.js";

type Matcher = (version: string) => boolean;
type Operator = "" | "=" | "<" | "<=" | ">" | ">=" | "^" | "~";

interface PartialVersion {
  parts: number[];
  version: string;
  prerelease: boolean;
}

const PARTIAL =
  /^(v)?(0|[1-9]\d*|[xX*])(?:\.(0|[1-9]\d*|[xX*]))?(?:\.(0|[1-9]\d*|[xX*]))?((?:-[\w.-]+)?(?:\+[\w.-]+)?)$/u;
const COMPARATOR = /^(<=|>=|~>|[=<>~^])?\s*(\S+)$/u;
const CORE = (version: string) => version.trim().replace(/^v/u, "").split(/[-+]/u, 1)[0]!;
const prerelease = (version: string) => version.split("+", 1)[0]!.includes("-");

function partial(text: string, cargo: boolean): PartialVersion | undefined {
  const match = PARTIAL.exec(text);
  if (!match || (cargo && match[1])) return;
  const raw = match.slice(2, 5);
  const end = raw.findIndex((part) => part === undefined || /^[xX*]$/u.test(part));
  const parts = raw.slice(0, end === -1 ? 3 : end).map(Number);
  const suffix = match[5]!;
  if (suffix && parts.length !== 3) return;
  if (cargo && end !== -1 && raw.slice(end + 1).some((part) => part !== undefined && !/^[xX*]$/u.test(part))) return;
  const version = `${parts[0] ?? 0}.${parts[1] ?? 0}.${parts[2] ?? 0}${suffix}`;
  if (isValidStrictSemver(version)) return { parts, version, prerelease: suffix.startsWith("-") };
}

function upper(parts: readonly number[], index: number) {
  return [0, 1, 2].map((slot) => (slot < index ? parts[slot] : slot === index ? (parts[slot] ?? 0) + 1 : 0)).join(".");
}

function comparison(op: Operator, value: PartialVersion, cargo: boolean): Matcher {
  const { parts, version } = value;
  const size = parts.length;
  const compare = (candidate: string) => compareStrictSemver(candidate, version);
  if (!size) return () => op !== "<" && op !== ">";
  if (op === "^" || (op === "" && cargo)) {
    const nonzero = parts.findIndex((part) => part !== 0);
    const ceilingIndex = nonzero === -1 ? size - 1 : nonzero;
    const floor = cargo && size < 3 ? `${version}-0` : version;
    return bounded(ceilingIndex, floor);
  }
  if (op === "~") {
    const matches = bounded(Math.min(1, size - 1), version);
    return cargo && size < 3 ? (candidate) => !prerelease(candidate) && matches(candidate) : matches;
  }

  // Cargo compares only the specified components on partial inequalities.
  if (cargo && size < 3) {
    return (candidate) => {
      const actual = CORE(candidate).split(".").map(Number);
      const difference = parts.findIndex((part, index) => actual[index] !== part);
      const order = difference === -1 ? 0 : actual[difference]! - parts[difference]!;
      return (order !== 0 || !prerelease(candidate)) && accepts(op, order);
    };
  }
  if (size === 3) return (candidate) => accepts(op, compare(candidate));
  const ceiling = upper(parts, size - 1);
  const before = (candidate: string) => below(candidate, ceiling, true);
  switch (op) {
    case "<":
      return (candidate) => below(candidate, version, true);
    case "<=":
      return before;
    case ">":
      return (candidate) => !below(candidate, ceiling, false);
    case ">=":
      return (candidate) => compare(candidate) >= 0;
    default:
      return (candidate) => compare(candidate) >= 0 && before(candidate);
  }

  function bounded(index: number, floor: string): Matcher {
    const ceiling = upper(parts, index);
    return (candidate) => compareStrictSemver(candidate, floor) >= 0 && below(candidate, ceiling, true);
  }
}

function below(candidate: string, ceiling: string, excludePrereleases: boolean) {
  // A range can bump Number.MAX_SAFE_INTEGER beyond the representable registry version domain.
  if (!isValidStrictSemver(ceiling)) {
    const actual = CORE(candidate).split(".").map(Number);
    const bound = ceiling.split(".").map(Number);
    const different = bound.findIndex((part, index) => part !== actual[index]);
    return different !== -1 && actual[different]! < bound[different]!;
  }
  return compareStrictSemver(candidate, excludePrereleases ? `${ceiling}-0` : ceiling) < 0;
}

function accepts(op: Operator, order: number) {
  switch (op) {
    case "<":
      return order < 0;
    case "<=":
      return order <= 0;
    case ">":
      return order > 0;
    case ">=":
      return order >= 0;
    default:
      return order === 0;
  }
}

/** Compile the registry range once, before traversing the candidate catalog. */
export function semverRange(range: string, cargo: boolean): Matcher | undefined {
  const alternatives: Matcher[] = [];
  for (const raw of cargo ? [range] : range.split("||")) {
    const clause = raw.trim();
    const tests: Matcher[] = [];
    const prereleases = new Set<string>();
    const hyphen = cargo ? null : /^(\S+)\s+-\s+(\S+)$/u.exec(clause);
    const parts = hyphen
      ? [`>=${hyphen[1]}`, `<=${hyphen[2]}`]
      : cargo
        ? clause.split(",")
        : clause
          ? clause.replace(/([<=>~^])\s+/gu, "$1").split(/\s+/u)
          : [];
    for (const token of parts) {
      const match = COMPARATOR.exec(token.trim());
      const value = match && partial(match[2]!, cargo);
      if (!match || !value) return;
      if (cargo && match[1] === "~>") return;
      const operator = (match[1] === "~>" ? "~" : (match[1] ?? "")) as Operator;
      const wildcard = /[xX*]/u.test(CORE(match[2]!));
      if (cargo && !value.parts.length && (operator || parts.length !== 1 || match[2]!.length !== 1)) return;
      if (value.prerelease) prereleases.add(CORE(value.version));
      tests.push(comparison(cargo && wildcard && operator === "" ? "=" : operator, value, cargo));
    }
    alternatives.push(
      (version) => (!prerelease(version) || prereleases.has(CORE(version))) && tests.every((test) => test(version)),
    );
  }
  return (version) => alternatives.some((match) => match(version));
}
