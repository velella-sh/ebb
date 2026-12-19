import type { CompactRegistry } from "../../src/packed/compact-registry.js";
import type { RegistryV2 } from "../../src/registry.js";

// Encode exact sentences and the fixed parts of importer-generated text. Preserve free text verbatim.
const templates = [
  /^(npm marks )(.+?)( as deprecated)$/u,
  /^()(.+?)( is deprecated on NuGet)$/u,
  /^()(.+?)( is abandoned)$/u,
  /^()(.+?)( is deprecated)$/u,
];

function splitTemplate(text: string): [string, string] | undefined {
  for (const pattern of templates) {
    const match = pattern.exec(text);
    if (match) return [`${match[1]}{}${match[3]}`, match[2]!];
  }
}

export function encodeRegistry(registry: RegistryV2): CompactRegistry {
  const { rules, ...header } = registry;
  const counts = new Map<string, number>();
  const visit = (value: unknown) => {
    if (typeof value === "string") {
      counts.set(value, (counts.get(value) ?? 0) + 1);
      const template = splitTemplate(value)?.[0];
      if (template) counts.set(template, (counts.get(template) ?? 0) + 1);
    } else if (value && typeof value === "object") {
      for (const child of Object.values(value)) visit(child);
    }
  };
  visit(rules);
  const strings = [...counts].filter(([value, count]) => value.length >= 10 && count >= 3).map(([value]) => value);
  const positions = new Map(strings.map((value, index) => [value, index]));

  const encode = (value: unknown): unknown => {
    if (typeof value === "string") {
      const index = positions.get(value);
      if (index !== undefined) return [null, index];
      const template = splitTemplate(value);
      if (template) {
        const templateIndex = positions.get(template[0]);
        if (templateIndex !== undefined) {
          const token = [null, templateIndex, template[1]];
          if (JSON.stringify(token).length < JSON.stringify(value).length) return token;
        }
      }
      return value;
    }
    if (Array.isArray(value)) {
      const items = value.map(encode);
      return value[0] === null ? [null, ...items] : items;
    }
    if (value && typeof value === "object") {
      return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, encode(item)]));
    }
    return value;
  };
  return { ...header, encoding: "ebb.registry.compact.v1", strings, rules: rules.map(encode) };
}
