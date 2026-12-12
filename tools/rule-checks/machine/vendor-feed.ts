import { createHash } from "node:crypto";
import type { RegistryV2Rule } from "../../../src/registry.js";
import { versContains } from "../../../src/vers.js";
import { sameClaim } from "../../importers/adopt.js";
import { distroDrafts, distroImporters, distroSources, supportedDistroLines } from "../../importers/distros.js";
import { vendorPageDrafts, vendorPageImporters, vendorPages } from "../../importers/vendor-page.js";
import type { Capture } from "./claim.js";

export const vendorFeeds = new Set([...distroImporters, ...vendorPageImporters].map(({ id }) => id));
const vendorUrls = new Set(
  [...distroImporters, ...vendorPageImporters].flatMap(({ sources }) => sources.map(({ url }) => url)),
);

export function vendorArchiveName(url: string, digest: string) {
  return `${createHash("sha256").update(url).digest("hex")}-${digest}`;
}

export function vendorArchiveMatches(source: string, capture: Capture) {
  return (
    vendorUrls.has(source) &&
    new RegExp(
      `^https://raw\\.githubusercontent\\.com/velella-sh/ebb/[a-f0-9]{40}/importer-evidence/vendor-feeds/\\d{4}-\\d{2}-\\d{2}/${vendorArchiveName(source, capture.sha256)}$`,
      "u",
    ).test(capture.url)
  );
}

export function vendorFeedClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  for (const { url, archiveUrl } of rule.sources) {
    const capture = captures.get(archiveUrl ?? url);
    if (!capture || !rule.deadline) continue;
    const day = rule.event === "scheduled-end-of-life" ? rule.deadline : "9999-12-31";
    try {
      const distro = distroImporters.find(({ sources }) => sources[0]?.url === url);
      const page = vendorPages.find(({ source }) => source.url === url);
      const drafts = distro
        ? distroDrafts(distro.id.slice("distro-".length) as Parameters<typeof distroDrafts>[0], capture.body, day)
        : page && vendorPageDrafts(page, capture.body, day).rules;
      if (drafts?.some((draft) => sameClaim(rule, draft)))
        return {
          authoritative: true,
          location: `${capture.url}: ${rule.purl} ${rule.vers} ${rule.event} ${rule.deadline}`,
          date: true,
        };
    } catch {
      // The exact claim still needs another supported source or fails the gate.
    }
  }
}

export function vendorDistroSuccessor(
  rule: RegistryV2Rule,
  range: string,
  today: string,
  captures: ReadonlyMap<string, Capture>,
) {
  for (const [distro, source] of Object.entries(distroSources)) {
    if (rule.purl !== `pkg:generic/${distro}` || !rule.sources.some(({ url }) => url === source.url)) continue;
    const capture = captures.get(source.url);
    if (!capture) continue;
    try {
      return supportedDistroLines(distro as keyof typeof distroSources, capture.body, today).some((line) => {
        const version = [...line.split(".").map(Number), 0, 0].slice(0, 3).join(".");
        return versContains(range, version) && !versContains(rule.vers, version);
      });
    } catch {
      return false;
    }
  }
  return false;
}
