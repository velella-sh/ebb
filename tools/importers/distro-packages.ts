import { isIsoDate } from "../../src/registry.js";
import { versionScheme } from "../../src/vers.js";
import { SUPPORTED_SCHEMES } from "../../src/vers/schemes.js";
import { isoDate } from "./canonical.js";
import { ImporterError, type DraftRule, type Importer, type ImporterContext } from "./types.js";

/**
 * Lifecycle of distribution packages: Debian and Ubuntu (`pkg:deb`), Alpine (`pkg:apk`), and Red Hat
 * Enterprise Linux (`pkg:rpm`). A package version is covered only when the distribution's own records show it
 * was published to a release, and it inherits that release's end date. A version several releases carry takes
 * the latest end date among them, because the version stays supported while any of those releases is.
 */

export type DistroKey = "debian" | "ubuntu" | "alpine" | "redhat";

const distroInfo = "https://salsa.debian.org/debian/distro-info-data/-/raw/main";
export const distroPackageSources = {
  debian: { title: "distro-info-data Debian releases", url: `${distroInfo}/debian.csv` },
  ubuntu: { title: "distro-info-data Ubuntu releases", url: `${distroInfo}/ubuntu.csv` },
  alpine: { title: "Alpine Linux release branches", url: "https://alpinelinux.org/releases.json" },
  redhat: {
    title: "Red Hat Enterprise Linux life cycle",
    url: "https://access.redhat.com/product-life-cycles/api/v1/products?name=Red%20Hat%20Enterprise%20Linux",
  },
} as const;

export const DISTRO_NAMES: Record<DistroKey, { name: string; purl: (name: string) => string; scheme: string }> = {
  debian: { name: "Debian", purl: (name) => `pkg:deb/debian/${name}`, scheme: "deb" },
  ubuntu: { name: "Ubuntu", purl: (name) => `pkg:deb/ubuntu/${name}`, scheme: "deb" },
  alpine: { name: "Alpine Linux", purl: (name) => `pkg:apk/alpine/${name}`, scheme: "apk" },
  redhat: { name: "Red Hat Enterprise Linux", purl: (name) => `pkg:rpm/redhat/${name}`, scheme: "rpm" },
};

/** One supported or recently supported release of a distribution. */
export interface DistroRelease {
  distro: DistroKey;
  /** The release as people write it: `12`, `24.04`, `3.22`, or `9`. */
  line: string;
  /** The series name used by the distribution's archive: `bookworm`, `noble`, `3.22-stable`, or `el9`. */
  series: string;
  deadline: string;
  event: "end-of-life" | "end-of-support";
  repository?: "main" | "community";
}

const MINIMUM = { debian: 11, ubuntu: 22, alpine: [3, 21], redhat: 8 } as const;

function csv(content: string, required: string[]): Record<string, string | undefined>[] {
  const [header, ...rows] = content
    .trim()
    .split(/\r?\n/u)
    .map((row) => row.split(","));
  if (!header || required.some((column) => !header.includes(column)))
    throw new ImporterError("Unexpected distro-info-data columns.");
  return rows.map((row) => Object.fromEntries(header.map((column, i) => [column, row[i]])));
}

export function debianReleases(body: string, today: string): DistroRelease[] {
  return csv(body, ["version", "series", "release", "eol"]).flatMap((row) => {
    const deadline = row["eol-lts"] || row.eol;
    if (!/^\d+$/u.test(row.version ?? "") || Number(row.version) < MINIMUM.debian) return [];
    if (!isIsoDate(row.release) || row.release > today || !isIsoDate(deadline) || !row.series) return [];
    return [
      { distro: "debian" as const, line: row.version!, series: row.series, deadline, event: "end-of-life" as const },
    ];
  });
}

export function ubuntuReleases(body: string, today: string): DistroRelease[] {
  return csv(body, ["version", "series", "release", "eol"]).flatMap((row) => {
    const match = /^(\d+\.\d{2}) LTS$/u.exec(row.version ?? "");
    const deadline = row["eol-server"] || row.eol;
    if (!match || Number(match[1]!.split(".")[0]) < MINIMUM.ubuntu) return [];
    if (!isIsoDate(row.release) || row.release > today || !isIsoDate(deadline) || !row.series) return [];
    return [
      { distro: "ubuntu" as const, line: match[1]!, series: row.series, deadline, event: "end-of-life" as const },
    ];
  });
}

export function alpineReleases(body: string, today: string): DistroRelease[] {
  const feed = JSON.parse(body) as {
    release_branches?: {
      rel_branch?: string;
      branch_date?: unknown;
      eol_date?: unknown;
      repos?: { name?: string; eol_date?: unknown }[];
    }[];
  };
  if (!Array.isArray(feed.release_branches)) throw new ImporterError("Missing Alpine release branches.");
  return feed.release_branches.flatMap((entry) => {
    const line = /^v(\d+\.\d+)$/u.exec(entry?.rel_branch ?? "")?.[1];
    if (!line) return [];
    const [major = 0, minor = 0] = line.split(".").map(Number);
    if (major < MINIMUM.alpine[0] || (major === MINIMUM.alpine[0] && minor < MINIMUM.alpine[1])) return [];
    if (!isIsoDate(entry.branch_date) || entry.branch_date > today || !isIsoDate(entry.eol_date)) return [];
    const main: DistroRelease = {
      distro: "alpine",
      line,
      series: `${line}-stable`,
      deadline: entry.eol_date,
      event: "end-of-life",
      repository: "main",
    };
    const community = entry.repos?.find(({ name }) => name === "community")?.eol_date;
    return isIsoDate(community) ? [main, { ...main, deadline: community, repository: "community" }] : [main];
  });
}

export function redhatReleases(body: string, today: string): DistroRelease[] {
  const feed = JSON.parse(body) as {
    data?: { name?: string; versions?: { name?: string; phases?: { name?: string; date?: string }[] }[] }[];
  };
  const product = feed.data?.find((entry) => entry.name === "Red Hat Enterprise Linux");
  if (!product?.versions) throw new ImporterError("Missing Red Hat Enterprise Linux versions.");
  return product.versions.flatMap((version) => {
    const line = /^\d+$/u.test(version.name ?? "") ? version.name! : undefined;
    const phase = (name: string) => version.phases?.find((entry) => entry.name === name)?.date?.slice(0, 10);
    const released = phase("General availability");
    const deadline = phase("Maintenance support");
    if (!line || Number(line) < MINIMUM.redhat) return [];
    if (!isIsoDate(released) || released > today || !isIsoDate(deadline)) return [];
    return [{ distro: "redhat" as const, line, series: `el${line}`, deadline, event: "end-of-support" as const }];
  });
}

/** Package versions the distribution published to each release, with the document that shows it. */
export interface Evidence {
  release: DistroRelease;
  versions: string[];
  url: string;
}

async function optionalText(context: ImporterContext, url: string): Promise<string | undefined> {
  try {
    return await context.fetchText(url);
  } catch (error) {
    if (error instanceof ImporterError && /HTTP 404$/u.test(error.message)) return undefined;
    throw error;
  }
}

export const debianPackageUrl = (name: string) => `https://sources.debian.org/api/src/${name}/`;

export const DEBIAN_SECURITY_SUPPORT_COMMIT = "4cab597e1ec950561905b97cf29b73e1ebb5e6f8";
const DEBIAN_SUPPORT_FILES: Readonly<Record<string, string>> = {
  bullseye: "security-support.deb11",
  bookworm: "security-support.deb12",
  trixie: "security-support.deb13",
};
const securitySupportBase = "https://salsa.debian.org/debian/debian-security-support/-";

/** The commit-pinned exception list for a Debian suite, as published by debian-security-support. */
export function debianSupportListUrl(suite: string): string {
  const file = DEBIAN_SUPPORT_FILES[suite];
  if (!file) throw new ImporterError(`Unsupported Debian support suite "${suite}".`);
  return `${securitySupportBase}/raw/${DEBIAN_SECURITY_SUPPORT_COMMIT}/${file}`;
}

/** Human-readable commit-pinned reference for an exception list. */
export function debianSupportListArchiveUrl(suite: string): string {
  const file = DEBIAN_SUPPORT_FILES[suite];
  if (!file) throw new ImporterError(`Unsupported Debian support suite "${suite}".`);
  return `${securitySupportBase}/blob/${DEBIAN_SECURITY_SUPPORT_COMMIT}/${file}`;
}

export const DEBIAN_SUPPORT_SUITES = ["bullseye", "bookworm", "trixie"] as const;
export type DebianSupportSuite = (typeof DEBIAN_SUPPORT_SUITES)[number];

/** One binary build linked to its Debian source package by madison metadata. */
export interface DebianSourceBuild {
  readonly suite: string;
  readonly binary: string;
  readonly version: string;
  readonly source: string;
  readonly sourceVersion: string;
  readonly component?: string;
  readonly architectures: readonly string[];
  /** JSON pointer to the madison metadata row that identified this build. */
  readonly pointer: string;
}

export interface DebianSourceBuildResolution {
  readonly builds: DebianSourceBuild[];
  readonly unresolved: { readonly pointer: string; readonly reason: string; readonly binary?: string }[];
}

export const debianMadisonUrl = (source: string, suite: string) =>
  `https://api.ftp-master.debian.org/madison?package=${encodeURIComponent(source)}&s=${encodeURIComponent(suite)}&S=1&f=json`;

const DEBIAN_SUITE_KEYS: Readonly<Record<string, ReadonlySet<string>>> = {
  bullseye: new Set(["oldoldstable", "bullseye"]),
  bookworm: new Set(["oldstable", "bookworm"]),
  trixie: new Set(["stable", "trixie"]),
};

export function isDebianVersion(value: string): boolean {
  try {
    versionScheme("deb").compare(value, value);
    return true;
  } catch {
    return false;
  }
}

/** Compare Debian source versions with dpkg ordering, preserving epochs and revisions. */
export function compareDebianVersions(left: string, right: string): number {
  return versionScheme("deb").compare(left, right);
}

/**
 * Resolve a Debian source package to its binary builds for one suite from madison metadata.
 * Missing Source fields, malformed versions and duplicate binary identities stay unresolved.
 */
export function resolveDebianSourceBuilds(source: string, suite: string, body: string): DebianSourceBuildResolution {
  let document: unknown;
  try {
    document = JSON.parse(body);
  } catch {
    throw new ImporterError(`Unexpected Debian madison response for ${source} in ${suite}.`);
  }
  if (!Array.isArray(document))
    throw new ImporterError(`Unexpected Debian madison response for ${source} in ${suite}.`);
  const suiteKeys = DEBIAN_SUITE_KEYS[suite];
  const builds: DebianSourceBuild[] = [];
  const unresolved: { pointer: string; reason: string; binary?: string }[] = [];
  for (const [elementIndex, element] of document.entries()) {
    if (!element || typeof element !== "object" || Array.isArray(element)) {
      unresolved.push({ pointer: `/${elementIndex}`, reason: "madison entry is not an object" });
      continue;
    }
    for (const [binary, suites] of Object.entries(element as Record<string, unknown>)) {
      if (!suites || typeof suites !== "object" || Array.isArray(suites)) {
        unresolved.push({
          pointer: `/${elementIndex}/${escapePointer(binary)}`,
          reason: "binary has no suite map",
          binary,
        });
        continue;
      }
      for (const [suiteKey, versions] of Object.entries(suites as Record<string, unknown>)) {
        if (suiteKeys && !suiteKeys.has(suiteKey)) continue;
        if (!versions || typeof versions !== "object" || Array.isArray(versions)) {
          unresolved.push({
            pointer: `/${elementIndex}/${escapePointer(binary)}/${escapePointer(suiteKey)}`,
            reason: "suite has no version map",
            binary,
          });
          continue;
        }
        for (const [version, metadata] of Object.entries(versions as Record<string, unknown>)) {
          const pointer = `/${elementIndex}/${escapePointer(binary)}/${escapePointer(suiteKey)}/${escapePointer(version)}`;
          if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) {
            unresolved.push({ pointer, reason: "build metadata is not an object", binary });
            continue;
          }
          const value = metadata as Record<string, unknown>;
          const sourceVersion = value.source_version;
          const architectures = value.architectures;
          if (typeof value.source !== "string" || !value.source.trim()) {
            unresolved.push({ pointer, reason: "build has no Source field", binary });
            continue;
          }
          if (value.source !== source) {
            unresolved.push({ pointer, reason: `Source field names ${value.source}, not ${source}`, binary });
            continue;
          }
          if (typeof sourceVersion !== "string" || !sourceVersion.trim() || !isDebianVersion(sourceVersion)) {
            unresolved.push({ pointer, reason: "source_version is missing or not a Debian version", binary });
            continue;
          }
          if (!isDebianVersion(version)) {
            unresolved.push({ pointer, reason: "binary version is not a Debian version", binary });
            continue;
          }
          if (
            !Array.isArray(architectures) ||
            architectures.length === 0 ||
            architectures.some((architecture) => typeof architecture !== "string" || !architecture.trim())
          ) {
            unresolved.push({ pointer, reason: "architectures must be a non-empty string list", binary });
            continue;
          }
          const binaryArchitectures = (architectures as string[]).filter((architecture) => architecture !== "source");
          if (binaryArchitectures.length === 0) continue;
          builds.push({
            suite,
            binary,
            version,
            source,
            sourceVersion,
            ...(typeof value.component === "string" && value.component ? { component: value.component } : {}),
            architectures: [...(architectures as string[])],
            pointer,
          });
        }
      }
    }
  }
  const unique = new Map<string, DebianSourceBuild>();
  const ambiguous = new Map<string, string[]>();
  for (const build of builds) {
    const prior = unique.get(build.binary);
    if (
      prior &&
      (prior.version !== build.version ||
        prior.source !== build.source ||
        prior.sourceVersion !== build.sourceVersion ||
        JSON.stringify(prior.architectures) !== JSON.stringify(build.architectures))
    ) {
      ambiguous.set(build.binary, [...(ambiguous.get(build.binary) ?? [prior.pointer]), build.pointer]);
      continue;
    }
    unique.set(build.binary, build);
  }
  for (const [binary, pointers] of ambiguous) {
    unique.delete(binary);
    unresolved.push({
      pointer: pointers[0]!,
      reason: `ambiguous binary mapping at ${pointers.join(", ")}`,
      binary,
    });
  }
  return {
    builds: [...unique.values()].sort((left, right) => left.binary.localeCompare(right.binary)),
    unresolved: unresolved.sort((left, right) => left.pointer.localeCompare(right.pointer)),
  };
}

function escapePointer(value: string): string {
  return value.replaceAll("~", "~0").replaceAll("/", "~1");
}

/** Return the unique matching binary build, leaving missing or ambiguous mappings undefined. */
export function resolveDebianBinaryBuild(
  builds: readonly DebianSourceBuild[],
  query: {
    binary: string;
    suite: string;
    source?: string;
    sourceVersion?: string;
    version?: string;
    architecture?: string;
  },
): DebianSourceBuild | undefined {
  const matches = builds.filter(
    (build) =>
      build.suite === query.suite &&
      build.binary === query.binary &&
      (query.source === undefined || build.source === query.source) &&
      (query.sourceVersion === undefined || build.sourceVersion === query.sourceVersion) &&
      (query.version === undefined || build.version === query.version) &&
      (query.architecture === undefined ||
        (query.architecture !== "source" &&
          (build.architectures.includes(query.architecture) || build.architectures.includes("all")))),
  );
  return matches.length === 1 ? matches[0] : undefined;
}

export function debianEvidenceFromBody(name: string, releases: DistroRelease[], text: string): Evidence[] {
  const body = JSON.parse(text) as { package?: string; versions?: { version?: string; suites?: string[] }[] };
  if (body.package !== name || !Array.isArray(body.versions))
    throw new ImporterError(`Unexpected Debian sources response for ${name}.`);
  const url = debianPackageUrl(name);
  return releases.map((release) => {
    const suites = new Set([release.series, `${release.series}-security`, `${release.series}-updates`]);
    const versions = body.versions!.flatMap((entry) =>
      entry.version && entry.suites?.some((suite) => suites.has(suite)) ? [entry.version] : [],
    );
    return { release, versions, url };
  });
}

async function debianEvidence(context: ImporterContext, name: string, releases: DistroRelease[]): Promise<Evidence[]> {
  const text = await optionalText(context, debianPackageUrl(name));
  return text === undefined ? [] : debianEvidenceFromBody(name, releases, text);
}

const UBUNTU_POCKETS = new Set(["Release", "Security", "Updates"]);
const UBUNTU_STATUSES = new Set(["Published", "Superseded"]);
const launchpad = "https://api.launchpad.net/1.0/ubuntu/";
const ubuntuArchive = `${launchpad}+archive/primary`;

export function isUbuntuPackageUrl(url: string) {
  const parsed = URL.parse(url);
  return (
    parsed !== null &&
    url.startsWith(`${ubuntuArchive}?`) &&
    parsed.searchParams.get("ws.op") === "getPublishedSources" &&
    parsed.searchParams.get("exact_match") === "true"
  );
}

/** Fetch or replay every page for every eligible series before assigning overlapping versions. */
export function* ubuntuPackagePages(name: string, releases: DistroRelease[]): Generator<string, Evidence[], string> {
  const evidence: Evidence[] = [];
  for (const release of releases) {
    const series = `${launchpad}${release.series}`;
    let url: string | undefined =
      `${ubuntuArchive}?ws.op=getPublishedSources` +
      `&source_name=${encodeURIComponent(name)}&exact_match=true&ws.size=300` +
      `&distro_series=${encodeURIComponent(series)}`;
    const seen = new Set<string>();
    for (let page = 0; url && page < 10; page++) {
      const query = new URL(url).searchParams;
      if (
        !isUbuntuPackageUrl(url) ||
        query.get("source_name") !== name ||
        query.get("distro_series") !== series ||
        seen.has(url)
      )
        throw new ImporterError(`Unexpected Launchpad page for ${name}.`);
      seen.add(url);
      const body = JSON.parse(yield url) as {
        entries?: {
          source_package_name?: string;
          source_package_version?: string;
          distro_series_link?: string;
          pocket?: string;
          status?: string;
        }[];
        next_collection_link?: string | null;
      };
      if (!Array.isArray(body.entries)) throw new ImporterError(`Unexpected Launchpad response for ${name}.`);
      const versions: string[] = [];
      for (const entry of body.entries) {
        if (
          entry.source_package_name === name &&
          (entry.distro_series_link === undefined || entry.distro_series_link === series) &&
          entry.source_package_version &&
          UBUNTU_POCKETS.has(entry.pocket ?? "") &&
          UBUNTU_STATUSES.has(entry.status ?? "")
        )
          versions.push(entry.source_package_version);
      }
      evidence.push({ release, versions, url });
      url = body.next_collection_link ?? undefined;
    }
    if (url) return [];
  }
  return evidence;
}

async function ubuntuEvidence(context: ImporterContext, name: string, releases: DistroRelease[]): Promise<Evidence[]> {
  const pages = ubuntuPackagePages(name, releases);
  let page = pages.next();
  while (!page.done) page = pages.next(await context.fetchText(page.value));
  return page.value;
}

export function apkbuildVersion(text: string): string | undefined {
  const value = (key: string) =>
    new RegExp(`^${key}=(.*)$`, "mu")
      .exec(text)?.[1]
      ?.trim()
      .replace(/^(["'])(.*)\1$/u, "$2");
  const pkgver = value("pkgver");
  const pkgrel = value("pkgrel");
  // A variable or command substitution needs shell evaluation, which an importer must not do.
  if (!pkgver || !pkgrel || /[$`()]/u.test(pkgver + pkgrel) || !/^\d+$/u.test(pkgrel)) return undefined;
  return `${pkgver}-r${pkgrel}`;
}

export const alpinePackageUrl = (name: string, release: DistroRelease) =>
  `https://raw.githubusercontent.com/alpinelinux/aports/${release.series}/${release.repository}/${name}/APKBUILD`;

export function alpinePackageEvidence(name: string, release: DistroRelease, body: string): Evidence | undefined {
  const version = apkbuildVersion(body);
  if (!version || !body.split(/\r?\n/u).includes(`pkgname=${name}`)) return;
  return { release, versions: [version], url: alpinePackageUrl(name, release) };
}

async function alpineEvidence(context: ImporterContext, name: string, releases: DistroRelease[]): Promise<Evidence[]> {
  const evidence: Evidence[] = [];
  const mainBranches = new Set<string>();
  for (const release of releases) {
    if (release.repository === "community" && mainBranches.has(release.series)) continue;
    const body = await optionalText(context, alpinePackageUrl(name, release));
    if (body !== undefined && release.repository === "main") mainBranches.add(release.series);
    const entry = body && alpinePackageEvidence(name, release, body);
    if (entry) evidence.push(entry);
  }
  return evidence;
}

const REDHAT_PAGE_SIZE = 1000;
export const REDHAT_MAX_PAGES = 10;
export const redhatPackageUrl = (name: string, page: number) =>
  `https://access.redhat.com/hydra/rest/securitydata/cve.json?package=${encodeURIComponent(name)}&per_page=${REDHAT_PAGE_SIZE}&page=${page}`;

function redhatPage(body: string, name: string) {
  const entries = JSON.parse(body) as { affected_packages?: string[] }[];
  if (!Array.isArray(entries)) throw new ImporterError(`Unexpected Red Hat security data for ${name}.`);
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
  const pattern = new RegExp(`^${escaped}-(?:\\d+:)?([^-:\\s]+)-([^-:\\s]+\\.el(\\d+)[^-:\\s]*)$`, "u");
  const found: { release: string; version: string }[] = [];
  for (const entry of entries)
    for (const nevra of entry.affected_packages ?? []) {
      const match = pattern.exec(nevra);
      if (match) found.push({ release: `el${match[3]}`, version: `${match[1]}-${match[2]}` });
    }
  return { versions: found, last: entries.length < REDHAT_PAGE_SIZE };
}

export function redhatEvidenceFromPages(
  name: string,
  releases: DistroRelease[],
  bodies: readonly string[],
): Evidence[] {
  if (bodies.length > REDHAT_MAX_PAGES) return [];
  const pages = bodies.map((body) => redhatPage(body, name));
  if (!pages.at(-1)?.last || pages.slice(0, -1).some(({ last }) => last)) return [];
  return pages.flatMap(({ versions }, index) =>
    releases.map((release) => ({
      release,
      versions: versions.flatMap((entry) => (entry.release === release.series ? [entry.version] : [])),
      url: redhatPackageUrl(name, index + 1),
    })),
  );
}

async function redhatEvidence(context: ImporterContext, name: string, releases: DistroRelease[]): Promise<Evidence[]> {
  const bodies = [];
  for (let page = 1; page <= REDHAT_MAX_PAGES; page++) {
    const body = await context.fetchText(redhatPackageUrl(name, page));
    bodies.push(body);
    if (redhatPage(body, name).last) return redhatEvidenceFromPages(name, releases, bodies);
  }
  return [];
}

const collectors = {
  debian: debianEvidence,
  ubuntu: ubuntuEvidence,
  alpine: alpineEvidence,
  redhat: redhatEvidence,
};

export function releaseSource(release: DistroRelease) {
  return distroPackageSources[release.distro];
}

export interface PackageCoverage {
  covered: string[];
  uncovered: string[];
}

/** Draft one rule per package, distribution, and end date. */
export function packageDrafts(distro: DistroKey, name: string, evidence: Evidence[], today: string): DraftRule[] {
  const { name: distroName, purl, scheme } = DISTRO_NAMES[distro];
  const compare = SUPPORTED_SCHEMES[scheme]!.compare;
  // Each version belongs to the release with the latest end date among those that published it.
  const owners = new Map<string, { release: DistroRelease; urls: Set<string> }>();
  for (const { release, versions, url } of evidence)
    for (const version of versions) {
      const owner = owners.get(version);
      if (!owner || release.deadline > owner.release.deadline) owners.set(version, { release, urls: new Set([url]) });
      else if (release.deadline === owner.release.deadline) owner.urls.add(url);
    }
  const groups = new Map<string, { release: DistroRelease; versions: string[]; urls: Set<string> }>();
  for (const [version, { release, urls }] of owners) {
    const key = `${release.event}:${release.deadline}`;
    const group = groups.get(key) ?? { release, versions: [], urls: new Set<string>() };
    group.versions.push(version);
    for (const url of urls) group.urls.add(url);
    groups.set(key, group);
  }
  return [...groups.values()].map(({ release, versions, urls }) => {
    versions.sort(compare);
    const lifecycle = releaseSource(release);
    const scheduled = release.deadline >= today;
    const phrase = release.event.replaceAll("-", " ");
    const lines = evidence
      .filter((entry) => entry.release.deadline === release.deadline && entry.versions.length > 0)
      .map(({ release }) => (release.repository ? `${release.line} ${release.repository}` : release.line));
    const label = `${distroName} ${[...new Set(lines)].join(", ")}`;
    return {
      id: `distro.${distro}.${name}.${release.event === "end-of-life" ? "eol" : "eos"}-${release.deadline}`,
      ecosystem: "distro",
      purl: purl(name),
      vers: `vers:${scheme}/${versions.join("|")}`,
      event: scheduled ? ("scheduled-end-of-life" as const) : release.event,
      deadline: release.deadline,
      title: `${name} packages for ${label} ${phrase} on ${release.deadline}`,
      summary:
        `${lifecycle.title} gives ${release.deadline} as the ${phrase} date for ${label}. ` +
        `This rule covers ${versions.length} ${name} package version${versions.length === 1 ? "" : "s"} recorded for ` +
        `${lines.length === 1 ? "that release" : "those releases"}.`,
      severity: scheduled ? ("low" as const) : ("high" as const),
      noSuccessor: { reason: "vendor-names-none" as const, source: lifecycle.url },
      sources: [
        { title: lifecycle.title, url: lifecycle.url },
        ...(distro === "redhat" || distro === "alpine" || distro === "ubuntu"
          ? [...new Set(evidence.map(({ url }) => url))]
          : [...urls].sort()
        ).map((url) => ({
          title: `${distroName} ${name} package records`,
          url,
        })),
      ],
    };
  });
}

export interface DistroSelection {
  perDistributionLimit: number;
  packages: { name: string }[];
}

export function distroPackagesImporter(selection: DistroSelection): Importer {
  return {
    id: "distro-packages",
    ecosystem: "distro",
    description: "Package lifecycles for Debian, Ubuntu, Alpine, and Red Hat Enterprise Linux releases",
    sources: Object.values(distroPackageSources),
    async import(context) {
      const today = isoDate(context.now);
      const releases: Record<DistroKey, DistroRelease[]> = {
        debian: debianReleases(await context.fetchText(distroPackageSources.debian.url), today),
        ubuntu: ubuntuReleases(await context.fetchText(distroPackageSources.ubuntu.url), today),
        alpine: alpineReleases(await context.fetchText(distroPackageSources.alpine.url), today),
        redhat: redhatReleases(await context.fetchText(distroPackageSources.redhat.url), today),
      };
      const rules: DraftRule[] = [];
      const notes: string[] = [];
      for (const distro of Object.keys(releases) as DistroKey[]) {
        let covered = 0;
        for (const { name } of selection.packages) {
          if (covered >= selection.perDistributionLimit) break;
          const evidence = await collectors[distro](context, name, releases[distro]);
          const drafts = packageDrafts(distro, name, evidence, today);
          if (drafts.length === 0) {
            notes.push(
              `${DISTRO_NAMES[distro].name} has no recorded package versions for ${name}, so it stays uncovered.`,
            );
            continue;
          }
          covered++;
          rules.push(...drafts);
        }
      }
      return { rules, notes };
    },
  };
}
