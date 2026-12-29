import { pep440Matches, pep440Prerelease } from "../vers/pep440.js";

type Outcome = boolean | undefined;
type Marker = () => Outcome;

const versionKeys = new Set(["python_version", "python_full_version", "implementation_version"]);
const markerKeys = new Set([
  ...versionKeys,
  "os_name",
  "sys_platform",
  "platform_release",
  "platform_system",
  "platform_version",
  "platform_machine",
  "platform_python_implementation",
  "implementation_name",
  "extra",
]);

const TOKEN = /\s*("[^"\\]*"|'[^'\\]*'|===|~=|==|!=|<=|>=|[<>()]|[a-z_][a-z_0-9]*)/guy;

export function pythonMarker(marker: string, environment: Readonly<Record<string, string>>): Outcome {
  const input = marker.trim();
  if (input.length > 1024) return;
  const tokens: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < input.length) {
    const next = TOKEN.exec(input);
    if (!next) return;
    tokens.push(next[1]!);
  }
  let index = 0;
  const expression = parseOr();
  return index === tokens.length ? expression?.() : undefined;

  function parseOr(): Marker | undefined {
    const terms = [parseAnd()];
    while (tokens[index] === "or") {
      index++;
      terms.push(parseAnd());
    }
    if (terms.some((term) => !term)) return;
    return () => {
      const outcomes = terms.map((term) => term!());
      return outcomes.includes(true) ? true : outcomes.includes(undefined) ? undefined : false;
    };
  }

  function parseAnd(): Marker | undefined {
    const terms = [atom()];
    while (tokens[index] === "and") {
      index++;
      terms.push(atom());
    }
    if (terms.some((term) => !term)) return;
    return () => {
      const outcomes = terms.map((term) => term!());
      return outcomes.includes(false) ? false : outcomes.includes(undefined) ? undefined : true;
    };
  }

  function atom(): Marker | undefined {
    if (tokens[index] === "(") {
      index++;
      const nested = parseOr();
      return tokens[index++] === ")" ? nested : undefined;
    }
    const left = tokens[index++];
    let op = tokens[index++];
    if (op === "not" && tokens[index] === "in") {
      index++;
      op = "not in";
    }
    const right = tokens[index++];
    if (!left || !right || !op || !/^(?:not in|in|===|~=|==|!=|<=|>=|<|>)$/u.test(op)) return;
    if (![left, right].every((value) => quoted(value) || markerKeys.has(value))) return;
    if (hasExtra(left, right)) return () => undefined;
    return () => {
      const a = value(left);
      const b = value(right);
      if (a === undefined || b === undefined) return;
      if (op === "in" || op === "not in") return b.includes(a) === (op === "in");
      if (versionKeys.has(left) || versionKeys.has(right)) {
        try {
          pep440Prerelease(a);
          return pep440Matches(a, `${op}${b}`);
        } catch {
          return;
        }
      }
      if (op === "==" || op === "!=") return (a === b) === (op === "==");
      return;
    };
  }

  function value(token: string) {
    return quoted(token) ? token.slice(1, -1) : Object.hasOwn(environment, token) ? environment[token] : undefined;
  }
}

function quoted(token: string) {
  return token.startsWith('"') || token.startsWith("'");
}

function hasExtra(left: string, right: string) {
  return left === "extra" || right === "extra";
}
