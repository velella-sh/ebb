import { versionScheme } from "../../src/vers.js";

/** Base-install dependency names from PyPI Requires-Dist values (PEP 508). */
type Value = { text: string; variable: boolean };
type Environment = Record<string, string>;

const NAME = /^[A-Za-z0-9](?:[A-Za-z0-9._-]*[A-Za-z0-9])?/u;
const SPEC_ITEM = /^(?:===|==|!=|~=|<=|>=|<|>)\s*[A-Za-z0-9.*+!_-]+$/u;
const TOKEN = /\s*('[^']*'|"[^"]*"|===|==|!=|~=|<=|>=|<|>|\(|\)|[A-Za-z_][A-Za-z0-9_.]*)/uy;

function parseRequirement(value: string): { name: string; marker: string | undefined } | undefined {
  const index = value.indexOf(";");
  const body = (index >= 0 ? value.slice(0, index) : value).trim();
  const marker = index >= 0 ? value.slice(index + 1).trim() : undefined;

  const nameMatch = NAME.exec(body);
  if (!nameMatch) return undefined;
  const name = nameMatch[0];
  let rest = body.slice(name.length).trim();

  if (rest.startsWith("[")) {
    const end = rest.indexOf("]");
    if (end < 0) return undefined;
    rest = rest.slice(end + 1).trim();
  }

  if (rest.startsWith("@")) {
    rest = rest.slice(1).trimStart();
    const direct = /^\S+/u.exec(rest);
    if (!direct) return undefined;
    rest = rest.slice(direct[0].length).trim();
    if (rest) return undefined;
    return { name, marker };
  }

  let specs = rest;
  if (specs.startsWith("(")) {
    if (!specs.endsWith(")")) return undefined;
    specs = specs.slice(1, -1).trim();
  }
  if (specs) {
    for (const piece of specs.split(",")) {
      // packaging ignores empty items, such as the one after a trailing comma.
      if (piece.trim() && !SPEC_ITEM.test(piece.trim())) return undefined;
    }
  }

  return { name, marker };
}

function tokens(marker: string): string[] {
  const result: string[] = [];
  let end = 0;
  TOKEN.lastIndex = 0;
  for (let match = TOKEN.exec(marker); match; match = TOKEN.exec(marker)) {
    result.push(match[1]!);
    end = TOKEN.lastIndex;
  }
  if (marker.slice(end).trim()) throw new SyntaxError(`Invalid marker ${marker}`);
  return result;
}

function compare(left: string, operator: string, right: string): boolean {
  if (operator === "in") return right.includes(left);
  if (operator === "not in") return !right.includes(left);
  const wildcard = right.endsWith(".*");
  const bound = wildcard ? right.slice(0, -2) : right;
  let order: number;
  try {
    const scheme = versionScheme("pypi");
    const release = wildcard || operator === "~=" ? bound.split(".") : [];
    if (wildcard) left = left.split(".").slice(0, release.length).join(".");
    order = scheme.compare(left, bound);
    if (operator === "~=") {
      const prefix = release.slice(0, -1);
      const head = left.split(".").slice(0, prefix.length).join(".");
      return order >= 0 && scheme.compare(head, prefix.join(".")) === 0;
    }
  } catch {
    order = left === right ? 0 : left < right ? -1 : 1;
  }
  if (operator === "==" || operator === "===") return order === 0;
  if (operator === "!=") return order !== 0;
  if (operator === "<") return order < 0;
  if (operator === "<=") return order <= 0;
  if (operator === ">") return order > 0;
  return order >= 0;
}

/** Platform-dependent predicates count as possible on some platform. */
function possible(marker: string[], environment: Environment): boolean {
  let at = 0;
  const value = (): Value => {
    const token = marker[at++];
    if (token === undefined) throw new SyntaxError("Incomplete marker");
    if (/^['"]/u.test(token)) return { text: token.slice(1, -1), variable: false };
    return { text: token, variable: true };
  };
  const atom = (): boolean => {
    if (marker[at] === "(") {
      at++;
      const result = any();
      if (marker[at++] !== ")") throw new SyntaxError("Unbalanced marker");
      return result;
    }
    const left = value();
    let operator = marker[at++];
    if (operator === "not") operator = `not ${marker[at++]}`;
    if (operator === undefined) throw new SyntaxError("Incomplete marker");
    const right = value();
    const known = (side: Value) => side.variable && side.text in environment;
    if (!known(left) && !known(right)) return true;
    const read = (side: Value) => (known(side) ? environment[side.text]! : side.text);
    return compare(read(left), operator, read(right));
  };
  const all = (): boolean => {
    let result = atom();
    while (marker[at] === "and") {
      at++;
      result = atom() && result;
    }
    return result;
  };
  const any = (): boolean => {
    let result = all();
    while (marker[at] === "or") {
      at++;
      result = all() || result;
    }
    return result;
  };
  const result = any();
  if (at !== marker.length) throw new SyntaxError("Trailing marker text");
  return result;
}

export function baseDependencies(requirements: readonly string[], minors: readonly string[]): string[] {
  const names = new Set<string>();
  for (const value of requirements) {
    const parsedRequirement = parseRequirement(value);
    if (!parsedRequirement) continue;
    const { name, marker } = parsedRequirement;
    if (marker !== undefined) {
      // Try patch zero and both sides of any explicit patch boundary.
      const patches = new Set([0, 1]);
      for (const [, patch] of marker.matchAll(/\b\d+\.\d+\.(\d+)\b/gu)) {
        const number = Number(patch);
        for (const next of [Math.max(0, number - 1), number, number + 1]) patches.add(next);
      }
      try {
        const parsed = tokens(marker);
        const applies = minors.some((minor) =>
          [...patches].some((patch) =>
            possible(parsed, { extra: "", python_version: minor, python_full_version: `${minor}.${patch}` }),
          ),
        );
        if (!applies) continue;
      } catch (error) {
        if (error instanceof SyntaxError) continue;
        throw error;
      }
    }
    names.add(name!.toLowerCase().replace(/[-_.]+/gu, "-"));
  }
  return [...names].sort();
}
