import { createHash } from "node:crypto";

// The scanner consumes plain text. The small entity set handles spaces and punctuation in vendor date cells.
const ENTITIES: Record<string, string> = {
  amp: "&",
  apos: "'",
  gt: ">",
  lt: "<",
  nbsp: " ",
  quot: '"',
  ndash: "–",
  mdash: "—",
};

export function pageText(html: string): string {
  return html
    .replace(/<!--[^]*?-->/g, " ")
    .replace(/<(script|style)\b[^>]*>[^]*?<\/\1\b[^>]*>/gi, " ")
    .replace(/<[^>]*>/g, " ")
    .replace(/&([a-z]+|#x[0-9a-f]+|#\d+);/gi, (entity, value: string) => {
      if (!value.startsWith("#")) {
        const name = value.toLowerCase();
        return Object.hasOwn(ENTITIES, name) ? ENTITIES[name]! : entity;
      }
      const hex = value[1]?.toLowerCase() === "x";
      const point = Number.parseInt(value.slice(hex ? 2 : 1), hex ? 16 : 10);
      return point <= 0x10ffff ? String.fromCodePoint(point) : entity;
    })
    .replace(/\s+/gu, " ")
    .trim();
}

/** Fingerprint human-visible evidence, dropping explicitly marked render timestamps. */
export function contentFingerprint(content: string): string {
  const normalized = pageText(
    content.replace(/<([a-z][\w-]*)\b[^>]*\bdata-(?:rendered-at|generated-at)\b[^>]*>[^]*?<\/\1\s*>/gi, " "),
  ).replace(/\b(?:page rendered|page generated)(?: at| on)?\s+\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z\b/gi, "");
  return createHash("sha256").update(normalized.replace(/\s+/gu, " ").trim()).digest("hex");
}
