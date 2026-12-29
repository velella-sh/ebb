import { parsePurl } from "../../src/purl.js";
import { isIsoDate } from "../../src/registry.js";
import type { EndpointBadge } from "./badges.js";

/** Fields the badge build needs from each reviewed declaration index entry. */
export interface DeclaredBadgeEntry {
  component: string;
  validation: "valid" | "invalid";
  nextEnd?: string | null;
}

export function declaredBadgeEndpoint(entry?: DeclaredBadgeEntry): EndpointBadge {
  const base = { schemaVersion: 1, label: "lifecycle" } as const;
  if (entry === undefined) return { ...base, message: "unknown", color: "49594F" };
  if (entry.validation === "invalid") return { ...base, message: "declaration invalid", color: "85481D" };
  if (entry.validation !== "valid") throw new Error(`Invalid badge validation status for ${entry.component}`);

  const { nextEnd } = entry;
  if (nextEnd != null && !isIsoDate(nextEnd)) throw new Error(`Invalid badge end date for ${entry.component}`);
  return {
    ...base,
    message: nextEnd ? `next end ${nextEnd}` : "declared",
    color: "3F6E66",
  };
}

function xml(text: string): string {
  return text.replace(
    /[&<>"']/gu,
    (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]!,
  );
}

export function renderDeclaredBadge(entry?: DeclaredBadgeEntry): string {
  const badge = declaredBadgeEndpoint(entry);
  const titleParts = [`${badge.label}: ${badge.message}`];
  if (entry) {
    const { namespace, name } = parsePurl(entry.component);
    titleParts.unshift(namespace ? `${namespace}/${name}` : name);
  }
  // Keep the full project name in the accessible title. The visible badge uses only fixed text and an ISO day.
  return renderBadge(badge, titleParts.join(" · "));
}

/** The static SVG of one badge. `name` is its alt text; label and message must be safe XML. */
export function renderBadge({ label, message, color }: EndpointBadge, name: string): string {
  const title = xml(name);
  const glyphWidth = 7;
  const padding = 8;
  const labelLength = label.length * glyphWidth;
  const messageLength = message.length * glyphWidth;
  const divider = labelLength + 2 * padding;
  const width = divider + messageLength + 2 * padding;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="22" viewBox="0 0 ${width} 22" role="img" aria-label="${title}">
  <title>${title}</title>
  <rect x="0.5" y="0.5" width="${width - 1}" height="21" rx="4" fill="#${color}" stroke="#B6BBB6"/>
  <path d="M${divider} 1H5a4 4 0 0 0-4 4v12a4 4 0 0 0 4 4h${divider - 5}Z" fill="#26221E"/>
  <g fill="#FFF" font-family="monospace" font-size="11">
    <text x="${padding}" y="15" textLength="${labelLength}" lengthAdjust="spacingAndGlyphs">${label}</text>
    <text x="${divider + padding}" y="15" textLength="${messageLength}" lengthAdjust="spacingAndGlyphs">${message}</text>
  </g>
</svg>
`;
}
