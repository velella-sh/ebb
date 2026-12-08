import { EbbError } from "../errors.js";
import type { RegistryV2 } from "../registry.js";

export interface CompactRegistry extends Omit<RegistryV2, "rules"> {
  encoding: "ebb.registry.compact.v1";
  strings: string[];
  rules: unknown[];
}

export function decodeRegistryRule(value: unknown, strings: readonly string[]): unknown {
  if (Array.isArray(value)) {
    if (value[0] === null && value.length === 2 && typeof value[1] === "number") {
      const decoded = strings[value[1]];
      if (decoded === undefined) throw new EbbError("data-unavailable", "Invalid compact registry string reference");
      return decoded;
    }
    if (value[0] === null && value.length === 3 && typeof value[1] === "number" && typeof value[2] === "string") {
      const template = strings[value[1]];
      if (template === undefined || !template.includes("{}"))
        throw new EbbError("data-unavailable", "Invalid compact registry template");
      return template.replace("{}", () => value[2] as string);
    }
    // Literal arrays starting with null are escaped by adding a leading null.
    return (value[0] === null ? value.slice(1) : value).map((item) => decodeRegistryRule(item, strings));
  }
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, decodeRegistryRule(item, strings)]));
  }
  return value;
}

/** Internal npm representation. Consumers always receive full registry objects. */
export function decodeRegistry(value: unknown): unknown {
  if (
    value === null ||
    typeof value !== "object" ||
    !("encoding" in value) ||
    value.encoding !== "ebb.registry.compact.v1"
  )
    return value;
  const { encoding: _, strings, rules, ...registry } = value as CompactRegistry;
  if (!Array.isArray(strings) || !strings.every((item) => typeof item === "string") || !Array.isArray(rules)) {
    throw new EbbError("data-unavailable", "Invalid compact registry");
  }
  return { ...registry, rules: rules.map((rule) => decodeRegistryRule(rule, strings)) };
}
