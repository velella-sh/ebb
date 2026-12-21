import { isDeepStrictEqual } from "node:util";
import { createHash } from "node:crypto";
import type { RegistryV2Rule } from "../../../src/registry.js";
import { parsePurl } from "../../../src/purl.js";
import { versContains } from "../../../src/vers.js";
import { sameClaim } from "../../importers/adopt.js";
import { distroDrafts, distroImporters, distroSources, supportedDistroLines } from "../../importers/distros.js";
import {
  alpinePackageEvidence,
  alpinePackageUrl,
  alpineReleases,
  debianEvidenceFromBody,
  debianPackageUrl,
  debianReleases,
  distroPackageSources,
  isUbuntuPackageUrl,
  packageDrafts,
  redhatEvidenceFromPages,
  redhatPackageUrl,
  redhatReleases,
  ubuntuPackagePages,
  ubuntuReleases,
} from "../../importers/distro-packages.js";
import { vendorPageDrafts, vendorPageImporters, vendorPages } from "../../importers/vendor-page.js";
import { frameworkForImporter, frameworkImporters, frameworkRules } from "../../importers/frameworks.js";
import { platformDrafts, platformImporters, platforms } from "../../importers/platform-sunsets.js";
import { modelDrafts, modelImporters, modelSources, type ModelProvider } from "../../importers/ai-models.js";
import type { DraftRule } from "../../importers/types.js";
import { osReleaseDrafts, osReleaseUrl } from "../../importers/os-releases.js";
import {
  serverImageDefinitions,
  serverImageRules,
  serverImageSource,
  serverImporters,
  serverRules,
  serverSuccessor,
} from "../../importers/server-software.js";
import { devToolDrafts, isDevToolSource } from "../../importers/dev-tools.js";
import type { Capture } from "./claim.js";

const feeds = [
  ...distroImporters,
  ...vendorPageImporters,
  ...frameworkImporters,
  ...modelImporters,
  ...platformImporters,
  ...serverImporters,
];
export const vendorFeeds = new Set(["distro-packages", ...feeds.map(({ id }) => id)]);
const vendorUrls = new Set(feeds.flatMap(({ sources }) => sources.map(({ url }) => url)));

export function vendorArchiveName(url: string, digest: string) {
  return `${createHash("sha256").update(url).digest("hex")}-${digest}`;
}

export function vendorArchiveMatches(source: string, capture: Capture) {
  return (
    (vendorUrls.has(source) ||
      osReleaseUrl(source) ||
      isDevToolSource(source) ||
      isUbuntuPackageUrl(source) ||
      /^https:\/\/sources\.debian\.org\/api\/src\/[a-z0-9][a-z0-9+.-]*\/$/u.test(source) ||
      source === distroPackageSources.redhat.url ||
      /^https:\/\/raw\.githubusercontent\.com\/alpinelinux\/aports\/\d+\.\d+-stable\/(?:main|community)\/[\w.+-]+\/APKBUILD$/u.test(
        source,
      ) ||
      /^https:\/\/access\.redhat\.com\/hydra\/rest\/securitydata\/cve\.json\?package=[\w.+%-]+&per_page=1000&page=(?:[1-9]|10)$/u.test(
        source,
      )) &&
    new RegExp(
      `^https://raw\\.githubusercontent\\.com/velella-sh/ebb/[a-f0-9]{40}/importer-evidence/vendor-feeds/\\d{4}-\\d{2}-\\d{2}/${vendorArchiveName(source, capture.sha256)}$`,
      "u",
    ).test(capture.url)
  );
}

function citedVendorArchive(rule: RegistryV2Rule, url: string, captures: ReadonlyMap<string, Capture>) {
  const archive = rule.sources.find((source) => source.url === url)?.archiveUrl;
  const capture = archive && captures.get(archive);
  return capture && vendorArchiveMatches(url, capture) ? capture : undefined;
}

function debianPackageClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  const { name } = parsePurl(rule.purl);
  if (!rule.deadline) return;
  const lifecycle = citedVendorArchive(rule, distroPackageSources.debian.url, captures);
  const versions = citedVendorArchive(rule, debianPackageUrl(name), captures);
  if (!lifecycle || !versions) return;
  try {
    const day = rule.event === "scheduled-end-of-life" ? rule.deadline : "9999-12-31";
    const releases = debianReleases(lifecycle.body, lifecycle.at);
    const evidence = debianEvidenceFromBody(name, releases, versions.body);
    if (packageDrafts("debian", name, evidence, day).some((draft) => sameClaim(rule, draft))) {
      return { authoritative: true, date: true, location: `${lifecycle.url} and ${versions.url}` };
    }
  } catch {
    // An incomplete or malformed capture cannot establish the claim.
  }
}

function alpinePackageClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  const { type, namespace, name } = parsePurl(rule.purl);
  if (type !== "apk" || namespace !== "alpine" || !rule.deadline) return;
  const lifecycle = citedVendorArchive(rule, distroPackageSources.alpine.url, captures);
  if (!lifecycle) return;
  try {
    const locations = [lifecycle.url];
    const evidence = alpineReleases(lifecycle.body, lifecycle.at).flatMap((release) => {
      const url = alpinePackageUrl(name, release);
      const capture = citedVendorArchive(rule, url, captures);
      const entry = capture && alpinePackageEvidence(name, release, capture.body);
      if (!entry) return [];
      locations.push(capture.url);
      return [entry];
    });
    if (locations.length !== rule.sources.length) return;
    const day = rule.event === "scheduled-end-of-life" ? rule.deadline : "9999-12-31";
    if (packageDrafts("alpine", name, evidence, day).some((draft) => sameClaim(rule, draft)))
      return { authoritative: true, date: true, location: locations.join(" and ") };
  } catch {
    // An incomplete or malformed capture cannot establish the claim.
  }
}

function ubuntuPackageClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  const { type, namespace, name } = parsePurl(rule.purl);
  if (type !== "deb" || namespace !== "ubuntu" || !rule.deadline) return;
  const lifecycle = citedVendorArchive(rule, distroPackageSources.ubuntu.url, captures);
  if (!lifecycle) return;
  try {
    const releases = ubuntuReleases(lifecycle.body, lifecycle.at);
    const pages = ubuntuPackagePages(name, releases);
    const locations = [lifecycle.url];
    let page = pages.next();
    while (!page.done) {
      const capture = citedVendorArchive(rule, page.value, captures);
      if (!capture) return;
      locations.push(capture.url);
      page = pages.next(capture.body);
    }
    const day = rule.event === "scheduled-end-of-life" ? rule.deadline : "9999-12-31";
    if (packageDrafts("ubuntu", name, page.value, day).some((draft) => sameClaim(rule, draft)))
      return { authoritative: true, date: true, location: locations.join(" and ") };
  } catch {
    // An incomplete or malformed capture cannot establish the claim.
  }
}

function redhatPackageClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  const { type, namespace, name } = parsePurl(rule.purl);
  if (type !== "rpm" || namespace !== "redhat" || !rule.deadline) return;
  const getArchive = (url: string) => citedVendorArchive(rule, url, captures);
  const lifecycle = getArchive(distroPackageSources.redhat.url);
  if (!lifecycle) return;
  const pages = rule.sources
    .filter(({ url }) => url !== distroPackageSources.redhat.url)
    .map((_, index) => getArchive(redhatPackageUrl(name, index + 1)));
  const bodies = pages.flatMap((page) => (page ? [page.body] : []));
  if (bodies.length !== pages.length) return;
  try {
    const day = rule.event === "scheduled-end-of-life" ? rule.deadline : "9999-12-31";
    const releases = redhatReleases(lifecycle.body, lifecycle.at);
    const evidence = redhatEvidenceFromPages(name, releases, bodies);
    if (packageDrafts("redhat", name, evidence, day).some((draft) => sameClaim(rule, draft)))
      return {
        authoritative: true,
        date: true,
        location: [lifecycle, ...pages].map((page) => page?.url).join(" and "),
      };
  } catch {
    // An incomplete or malformed capture cannot establish the claim.
  }
}

function frameworkClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  const framework = frameworkForImporter(rule.provenance.importer ?? "");
  const family = rule["x-framework-family"] as { line?: string; id?: string; primary?: string } | undefined;
  if (!framework || !family?.line) return;
  const line = framework.lines.find((candidate) => candidate.line === family.line);
  if (!line) return;
  const bodies = new Map(line.evidence.map(({ url }) => [url, citedVendorArchive(rule, url, captures)]));
  if ([...bodies.values()].some((capture) => !capture)) return;
  const drafts = frameworkRules(
    framework,
    ({ url }) => bodies.get(url)!.body,
    rule.event === "scheduled-end-of-life" ? rule.deadline! : "9999-12-31",
    line.line,
  );
  const exact = drafts.rules.find((draft) => draft.id === rule.id && sameClaim(rule, draft));
  const membership = exact?.["x-framework-family"] as typeof family;
  if (
    !exact ||
    membership?.id !== family.id ||
    membership?.primary !== family.primary ||
    exact.endOfLifeMonth !== rule.endOfLifeMonth
  )
    return;
  return { authoritative: true, location: line.evidence.map(({ url }) => url).join(" and "), date: !!exact.deadline };
}

const modelRulesByCapture = new WeakMap<Capture, ReadonlyMap<string, DraftRule>>();

function modelClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  const provider = rule.provenance.importer?.slice("models-".length) as ModelProvider | undefined;
  if (!provider || !Object.hasOwn(modelSources, provider)) return;
  const capture = citedVendorArchive(rule, modelSources[provider].url, captures);
  if (!capture) return;
  let byId = modelRulesByCapture.get(capture);
  if (!byId) {
    byId = new Map(modelDrafts(provider, capture.body, capture.at).rules.map((draft) => [draft.id, draft]));
    modelRulesByCapture.set(capture, byId);
  }
  const draft = byId.get(rule.id);
  if (
    !draft ||
    !sameClaim(rule, draft) ||
    rule.estimated !== draft.estimated ||
    !isDeepStrictEqual(rule["x-model-notice"], draft["x-model-notice"]) ||
    !isDeepStrictEqual(rule.noSuccessor, draft.noSuccessor) ||
    rule.noDeadline?.reason !== draft.noDeadline?.reason ||
    rule.noDeadline?.source !== draft.noDeadline?.source
  )
    return;
  return { capture, draft };
}

export function documentedModelSuccessor(
  rule: RegistryV2Rule,
  purl: string,
  range: string | undefined,
  captures: ReadonlyMap<string, Capture>,
) {
  if (range || !rule.provenance.importer?.startsWith("models-")) return false;
  return modelClaim(rule, captures)?.draft.replacements?.some((candidate) => candidate.purl === purl) ?? false;
}

function serverClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  const [source] = rule.sources;
  if (!source) return;
  const archive = citedVendorArchive(rule, source.url, captures);
  const live = captures.get(source.url);
  if (!archive || !live) return;
  const read = (url: string) => citedVendorArchive(rule, url, captures)?.body;
  const today = rule.event === "scheduled-end-of-life" ? rule.deadline! : "9999-12-31";
  const image = serverImageDefinitions.find(
    ([name, , commit]) =>
      rule.purl === `pkg:docker/library/${name}` &&
      (rule["x-container-tags"] as { commit?: string } | undefined)?.commit === commit,
  );
  const definition = image && serverImageSource(image[0], image[2]);
  const pin = definition && rule.sources.find(({ url, archiveUrl }) => url === definition.url && archiveUrl === url);
  const imageBody = pin && captures.get(pin.url)?.body;
  if (rule.ecosystem === "container" && (!image || !imageBody)) return;
  const valid = [live, archive].every((capture) => {
    const products = serverRules(source.url, capture.body, today, read);
    const drafts = image && imageBody ? serverImageRules(image[0], image[1], image[2], imageBody, products) : products;
    return drafts.some(
      (draft) =>
        draft.id === rule.id &&
        sameClaim(rule, draft) &&
        draft.endOfLifeMonth === rule.endOfLifeMonth &&
        isDeepStrictEqual(draft["x-container-tags"], rule["x-container-tags"]),
    );
  });
  if (valid) return { authoritative: true, date: true, location: archive.url };
}

export function serverVendorSuccessor(
  rule: RegistryV2Rule,
  purl: string,
  vers: string | undefined,
  captures: ReadonlyMap<string, Capture>,
) {
  if (!/^((container|infrastructure|database)\.server\.)/u.test(rule.id)) return false;
  const [source] = rule.sources;
  if (!source) return false;
  const archive = citedVendorArchive(rule, source.url, captures);
  const live = captures.get(source.url);
  return (
    !!archive &&
    !!live &&
    [live, archive].every(({ body }) =>
      serverSuccessor(source.url, body)?.some((target) => target.purl === purl && target.vers === vers),
    )
  );
}

export function vendorFeedClaim(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>) {
  const importer = rule.provenance.importer;
  if (importer && Object.hasOwn(platforms, importer)) {
    const feed = platforms[importer]!;
    const capture = citedVendorArchive(rule, feed.source.url, captures);
    if (!capture || rule.ecosystem !== feed.ecosystem) return;
    const draft = platformDrafts(feed, capture.body, capture.at).rules.find((d) => d.id === rule.id);
    if (
      draft &&
      sameClaim(rule, draft) &&
      rule.replacement === draft.replacement &&
      isDeepStrictEqual(rule.replacements, draft.replacements)
    )
      return { authoritative: true, location: capture.url, date: true };
    return;
  }
  if (serverImporters.some(({ id }) => id === rule.provenance.importer)) {
    try {
      return serverClaim(rule, captures);
    } catch {
      return;
    }
  }
  if (rule.provenance.importer === "dev-tools") {
    try {
      const archived = (url: string) => citedVendorArchive(rule, url, captures);
      for (const { url } of rule.sources) {
        const capture = archived(url);
        if (!capture) continue;
        const day = rule.event === "scheduled-end-of-life" ? "0001-01-01" : capture.at;
        const matching = devToolDrafts(url, capture.body, day, (other) => archived(other)?.body).find(
          (draft) =>
            draft.id === rule.id &&
            sameClaim(rule, draft) &&
            draft.endOfLifeMonth === rule.endOfLifeMonth &&
            draft.noDeadline?.source === rule.noDeadline?.source,
        );
        if (matching) return { authoritative: true, location: capture.url, date: !!matching.deadline };
      }
    } catch {
      // Missing or malformed publisher evidence cannot establish a claim.
    }
    return;
  }
  if (rule.provenance.importer?.startsWith("models-")) {
    const claim = modelClaim(rule, captures);
    if (claim) return { authoritative: true, location: claim.capture.url, date: !!claim.draft.deadline };
    return;
  }
  if (rule.provenance.importer?.startsWith("framework-")) {
    try {
      return frameworkClaim(rule, captures);
    } catch {
      return;
    }
  }
  if (rule.purl.startsWith("pkg:deb/debian/")) return debianPackageClaim(rule, captures);
  if (rule.purl.startsWith("pkg:apk/alpine/")) return alpinePackageClaim(rule, captures);
  if (rule.purl.startsWith("pkg:deb/ubuntu/")) return ubuntuPackageClaim(rule, captures);
  if (rule.purl.startsWith("pkg:rpm/redhat/")) return redhatPackageClaim(rule, captures);
  for (const { url, archiveUrl } of rule.sources) {
    const capture = captures.get(archiveUrl ?? url);
    if (!capture || !rule.deadline) continue;
    const day = rule.event === "scheduled-end-of-life" ? rule.deadline : "9999-12-31";
    try {
      if (osReleaseUrl(url)) {
        const drafts = osReleaseDrafts(url, capture.body, day, (secondary) => {
          const citation = rule.sources.find((source) => source.url === secondary);
          return citation && captures.get(citation.archiveUrl ?? citation.url)?.body;
        });
        if (drafts.some((draft) => sameClaim(rule, draft) && draft.endOfLifeMonth === rule.endOfLifeMonth))
          return { authoritative: true, location: capture.url, date: true };
      }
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
