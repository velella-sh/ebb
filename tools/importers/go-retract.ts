import { formatVers, versionScheme } from "../../src/vers.js";
import type { VersConstraint } from "../../src/vers.js";
import { directiveComment, GO_VERSION, goModLines } from "./go-mod.js";

export interface GoRetraction {
  low: string;
  high: string;
  rationale: string;
}

const scheme = versionScheme("golang");
const interval = /^(?:"([^"]+)"|([^\s\[\]",]+))$|^\[\s*(?:"([^"]+)"|([^\s,]+))\s*,\s*(?:"([^"]+)"|([^\s\]]+))\s*\]$/;

export function parseGoRetractions(text: string): GoRetraction[] {
  const lines = goModLines(text);
  const directives: GoRetraction[] = [];
  let block: string | undefined;
  for (const [index, line] of lines.entries()) {
    const [code, ...suffix] = line.split("//");
    const statement = code!.trim();
    const inline = suffix.length ? suffix.join("//") : undefined;
    if (/^retract\s*\($/.test(statement)) {
      block = directiveComment(lines, index, inline);
      continue;
    }
    if (statement === ")") {
      block = undefined;
      continue;
    }
    if (!statement) continue;
    const value = block !== undefined ? statement : /^retract\s+(.+)$/.exec(statement)?.[1];
    if (!value) continue;
    const match = interval.exec(value);
    const low = match?.[1] ?? match?.[2] ?? match?.[3] ?? match?.[4];
    const high = match?.[5] ?? match?.[6] ?? low;
    if (!low || !high || !GO_VERSION.test(low) || !GO_VERSION.test(high) || scheme.compare(low, high) > 0) {
      throw new Error(`Invalid Go retract directive: ${value}`);
    }
    directives.push({ low, high, rationale: directiveComment(lines, index, inline) || block || "" });
  }
  return directives;
}

/** The union of inclusive Go intervals, expressed in Ebb's ordered VERS bounds. */
export function goRetractionsVers(retractions: readonly GoRetraction[]): string | undefined {
  const merged: { low: string; high: string }[] = [];
  for (const { low, high } of [...retractions].sort((a, b) => scheme.compare(a.low, b.low))) {
    const last = merged.at(-1);
    if (!last || scheme.compare(low, last.high) > 0) merged.push({ low, high });
    else if (scheme.compare(high, last.high) > 0) last.high = high;
  }
  const constraints = merged.flatMap<VersConstraint>(({ low, high }) =>
    scheme.compare(low, high) === 0
      ? [{ comparator: "=", version: low }]
      : [
          { comparator: ">=", version: low },
          { comparator: "<=", version: high },
        ],
  );
  return constraints.length ? formatVers({ scheme: "golang", all: false, constraints }) : undefined;
}
