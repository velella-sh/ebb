import type { RuntimeSupport } from "../data-update/runtime-support.js";
import { EbbError } from "../errors.js";
import { decodeRegistryRule } from "./compact-registry.js";
import { closeSync, openSync, readFileSync, readSync } from "node:fs";
import type { SupportStatement } from "../support-statement.js";
import type { RegistryV2Rule } from "../registry.js";
import type { UnmaintainedPackage } from "../data-update/unmaintained.js";
import { ruleEvidence } from "./verdict-rules.js";

export type VerdictRule = Pick<
  RegistryV2Rule,
  | "id"
  | "purl"
  | "vers"
  | "ecosystem"
  | "event"
  | "deadline"
  | "usage"
  | "usageScope"
  | "releaseLineDeadlines"
  | "endOfLifeMonth"
  | "unmaintainedEvidence"
  | "runtimeSupport"
> &
  Pick<RegistryV2Rule, `x-${string}`>;
export type PackedIndex = readonly [VerdictRule, number, number][];

export function readPackedIndex(indexPath: string, registryPath: () => string) {
  let index: {
    rows: PackedIndex;
    dictionary?: string[];
    unmaintained?: UnmaintainedPackage[];
    runtimeSupport?: RuntimeSupport[];
    supportStatements?: SupportStatement[];
  };
  try {
    index = JSON.parse(readFileSync(indexPath, "utf8")) as typeof index;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return undefined;
    throw error;
  }
  let path: string | undefined;
  const { dictionary, rows } = index;
  const rules = rows.map(([row, offset, length]) => {
    // The check index sees only verdict fields. Every public rule access hydrates the original object.
    const rule = row as unknown as RegistryV2Rule;
    let full: RegistryV2Rule | undefined;
    ruleEvidence.set(rule, () => {
      if (full !== undefined) return full;
      const fd = openSync((path ??= registryPath()), "r");
      try {
        const bytes = Buffer.allocUnsafe(length);
        let done = 0;
        while (done < length) {
          const count = readSync(fd, bytes, done, length - done, offset + done);
          if (count === 0) throw new EbbError("data-unavailable", `Incomplete packed registry record for ${rule.id}`);
          done += count;
        }
        const value: unknown = JSON.parse(bytes.toString("utf8"));
        const parsed = (dictionary ? decodeRegistryRule(value, dictionary) : value) as RegistryV2Rule;
        if (parsed.id !== rule.id)
          throw new EbbError("data-unavailable", `Packed registry index mismatch for ${rule.id}`);
        full = parsed;
        return full;
      } finally {
        closeSync(fd);
      }
    });
    return rule;
  });
  return {
    rules,
    ...(index.runtimeSupport && { runtimeSupport: index.runtimeSupport }),
    ...(index.unmaintained && { unmaintained: index.unmaintained }),
    ...(index.supportStatements && { supportStatements: index.supportStatements }),
  };
}
