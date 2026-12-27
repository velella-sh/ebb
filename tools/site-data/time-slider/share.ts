/* A result as a link and as a picture, both made in the reader's browser. The link keeps the package
 * list in the fragment, which a browser does not send to the server. */

import { normalizePurl, purlIdentity } from "../../../src/purl.js";
import { MAX_PACKAGES, type Package, type PackageInput } from "./input.js";

/** Longer addresses are cut by some chat and mail programs. */
export const MAX_LINK_CHARS = 8000;
const PAGE = "/ebb/time-slider/";
const BAD_LINK = "This share link cannot be read.";

/** A root-relative link that carries the list, or `undefined` when the list is too long for one. */
export function shareLink(packages: readonly Package[]): string | undefined {
  const entries = packages.map(({ purl, version }) => (version === undefined ? [purl] : [purl, version]));
  const encoded = encodeURIComponent(JSON.stringify(entries))
    // Legal in a fragment as they are, and they keep the package names readable.
    .replace(/%(3A|2F|40|2C)/gu, (escape) => decodeURIComponent(escape))
    // The page does not link an address that holds a quote.
    .replaceAll("'", "%27");
  return encoded.length > MAX_LINK_CHARS ? undefined : `${PAGE}#${encoded}`;
}

/** The list a link carries. Anyone can write a link, so every part is checked and nothing is skipped. */
export function readShared(value: string): PackageInput {
  if (value.length > MAX_LINK_CHARS) throw new Error(BAD_LINK);
  let entries: unknown;
  try {
    entries = JSON.parse(value);
  } catch {
    throw new Error(BAD_LINK);
  }
  if (!Array.isArray(entries) || !entries.length || entries.length > MAX_PACKAGES) throw new Error(BAD_LINK);
  const packages = entries.map((entry: unknown): Package => {
    if (!Array.isArray(entry) || entry.length > 2 || !entry.every((part) => typeof part === "string" && part))
      throw new Error(BAD_LINK);
    const [purl, version] = entry as [string, string?];
    let identity: string | undefined;
    try {
      identity = purlIdentity(normalizePurl(purl));
    } catch {
      identity = undefined;
    }
    if (identity !== purl) throw new Error(BAD_LINK);
    return version === undefined ? { purl } : { purl, version };
  });
  return { packages, skipped: 0 };
}

const escapeXml = (text: string) => text.replace(/[&<>]/gu, (c) => (c === "&" ? "&amp;" : c === "<" ? "&lt;" : "&gt;"));

/** A card of counts, without package names. The title and description are its text alternative. */
export function shareCard(counts: readonly (readonly [string, number])[], today: string, dataVersion: string): string {
  const title = `Ebb time slider result on ${today}`;
  const total = counts.reduce((sum, [, count]) => sum + count, 0);
  const heading = `${total} ${total === 1 ? "package" : "packages"}`;
  const footer = `Date ${today} · data version ${dataVersion}`;
  const description = `${heading}: ${counts.map(([label, count]) => `${count} ${label}`).join(", ")}. ${footer}.`;
  const line = (y: number, size: number, text: string) =>
    `<text x="80" y="${y}" font-size="${size}">${escapeXml(text)}</text>`;
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630" role="img" aria-labelledby="t d">`,
    `<title id="t">${escapeXml(title)}</title>`,
    `<desc id="d">${escapeXml(description)}</desc>`,
    `<rect width="1200" height="630" fill="#ffffff"/>`,
    `<g font-family="system-ui, sans-serif" fill="#111827">`,
    line(110, 40, "Ebb · software lifecycle"),
    line(200, 72, heading),
    ...counts.map(([label, count], i) => line(280 + i * 48, 34, `${count}  ${label}`)),
    line(590, 28, footer),
    `</g></svg>`,
  ].join("\n");
}
