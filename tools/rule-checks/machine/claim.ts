import { policies, policyDocument } from "../../importers/security-md.js";
import { releasesUrl, rollingPolicyOf } from "../../importers/support-policies.js";
import { purlIdentity, parsePurl } from "../../../src/purl.js";
import type { RegistryV2Rule } from "../../../src/registry.js";
import { parseVers, validateVersVersions, versContains, versionScheme } from "../../../src/vers.js";
import { evaluateJsonPointer } from "../../sources/check-sources.js";
import { goModUrl, goModulePurl, moduleInfo } from "../../importers/go-mod.js";
import { goRetractionsVers, parseGoRetractions } from "../../importers/go-retract.js";
import { metadataUrl, pomUrl, relocationOf } from "../../importers/java-2.js";
import { packageMetadataUrl, registryUrl } from "../../importers/npm.js";
import { abandonmentOf, PACKAGIST_LIST_URL } from "../../importers/packagist-list.js";
import { isPypiYanked, pypiArtifactVersion, pypiSimpleVersions, pypiYankMarker } from "../../importers/pypi-http.js";
import { simpleUrl } from "../../importers/pypi.js";
import { cargoIndexDocument, cargoIndexUrl, isCanonicalCargoVersion } from "../../importers/rust-2.js";
import { rustSecUnmaintained, rustSecUrl } from "../../importers/rustsec.js";
import { milestones } from "../../rules/lifecycle-declaration.js";
import { ALL_VERSIONS, gemRepository, repositoryApiUrl, swiftRepository } from "../../importers/repository-archived.js";
import type { RuleKind } from "../gates.js";
import { mavenInventory, nugetInventory } from "./successor.js";
import { registrationUrl } from "../../importers/nuget-deprecation.js";

export type Capture = { url: string; sha256: string; body: string; at: string; finalUrl?: string };
export type ClaimReference = { url: string; sha256: string; pointer: string };

export const pointerToken = (value: string) => value.replaceAll("~", "~0").replaceAll("/", "~1");

const pinnedDeclaration =
  /^https:\/\/raw\.githubusercontent\.com\/[A-Za-z\d.-]+\/[\w.-]+\/[a-f0-9]{40}\/lifecycle\.json$/u;

/** A maintainer declaration at an immutable GitHub commit is its own archive. */
export const isPinnedDeclaration = (url: string) => pinnedDeclaration.test(url);

function provider(url: string) {
  if (policies.some((pin) => pin.url === url)) return "security-md";
  if (isPinnedDeclaration(url)) return "declaration";
  try {
    const source = new URL(url);
    if (source.protocol !== "https:" || source.port || source.username || source.password) return;
    if (source.hostname === "registry.npmjs.org") return "npm";
    if (source.hostname === "rubygems.org" && /^\/api\/v1\/gems\/[^/]+\.json$/u.test(source.pathname)) return "gem";
    if (source.hostname === "api.github.com" && /^\/repos\/[\w.-]+\/[\w.-]+$/u.test(source.pathname))
      return "github-repository";
    if (source.hostname === "pypi.org" && /^\/(?:simple\/[^/]+\/|pypi\/[^/]+\/json)$/.test(source.pathname))
      return "pypi";
    if (source.hostname === "api.nuget.org" && source.pathname.startsWith("/v3/registration5-gz-semver2/"))
      return "nuget";
    if (
      url === PACKAGIST_LIST_URL ||
      source.hostname === "repo.packagist.org" ||
      (source.hostname === "packagist.org" && /^\/packages\/[\w.-]+\/[\w.-]+\.json$/u.test(source.pathname))
    )
      return "composer";
    if (source.hostname === "proxy.golang.org" && source.pathname.endsWith(".mod")) return "golang";
    if (source.hostname === "index.crates.io") return "cargo";
    if (source.hostname === "hackage.haskell.org" && source.pathname === "/packages/deprecated.json") return "hackage";
    if (source.hostname === "api.osv.dev" && /^\/v1\/vulns\/RUSTSEC-/.test(source.pathname)) return "cargo";
    if (source.hostname === "repo1.maven.org" && source.pathname.endsWith(".pom")) return "maven";
  } catch {
    return;
  }
}

export function ruleKind(rule: RegistryV2Rule, references: readonly ClaimReference[]): RuleKind {
  // A repository archive flag speaks for gem and Swift rules only; other GitHub rules keep their vendor claim.
  const flag = ({ url }: { url: string }) =>
    provider(url) && (provider(url) !== "github-repository" || /^pkg:(?:gem|swift)\//u.test(rule.purl));
  return references.length || rule.sources.some(flag) ? "registry-flag" : "vendor-page";
}

// Text formats get a narrowly scoped JSON projection. The SHA-256 always covers the original bytes.
export function claimDocument(url: string, body: string): unknown {
  if (provider(url) === "security-md") return policyDocument(url, body);
  if (provider(url) === "golang")
    return { module: moduleInfo(body), retractions: goRetractionsVers(parseGoRetractions(body)) };
  if (provider(url) === "maven") return { project: { distributionManagement: { relocation: relocationOf(body) } } };
  if (provider(url) === "cargo" && new URL(url).hostname === "index.crates.io") return cargoIndexDocument(body);
  return JSON.parse(body);
}

const text = (value: unknown) => typeof value === "string" && value.trim().length > 0;
const json = (document: unknown, pointer: string) => evaluateJsonPointer(document, pointer);
type Scope = "all" | "exact-range" | string[];

const declaredMilestone =
  /^\/lines\/(\d+)\/(endOfActiveSupport|endOfSupport|endOfExtendedSupport|endOfLife)(\/date)?$/u;

/** Accept a dated milestone from the project's own declaration for exactly this range and component. */
function readDeclaration(rule: RegistryV2Rule, document: unknown, pointer: string): Scope | undefined {
  const match = declaredMilestone.exec(pointer);
  if (!match || !rule.deadline) return;
  const key = match[2] as keyof typeof milestones;
  const declared = milestones[key].event;
  const line = json(document, `/lines/${match[1]}`) as { versions?: unknown } | undefined;
  const value = json(document, pointer);
  const planned = match[3] !== undefined;
  const raw = json(document, `/lines/${match[1]}/${key}`);
  if (
    json(document, "/component") !== rule.purl ||
    line?.versions !== rule.vers ||
    value !== rule.deadline ||
    planned !== (typeof raw === "object" && raw !== null) ||
    !(rule.event === declared || (declared === "end-of-life" && rule.event === "scheduled-end-of-life"))
  )
    return;
  return "exact-range";
}

function readFlag(rule: RegistryV2Rule, url: string, pointer: string, document: unknown): Scope | undefined {
  const { type, namespace, name } = parsePurl(rule.purl);
  const pkg = namespace ? `${namespace}/${name}` : name;
  const registry = provider(url);
  if (registry === "security-md") {
    const pin = policies.find((p) => p.url === url);
    const row = json(document, pointer) as { vers?: string; supported?: boolean } | undefined;
    if (
      /^\/rows\/\d+$/.test(pointer) &&
      pin &&
      rule.purl === "pkg:npm/" + pin.name &&
      rule.provenance.method === "upstream" &&
      rule.provenance.importer === "security-md-lines" &&
      rule.event === "end-of-support" &&
      !rule.deadline &&
      row?.supported === false &&
      row.vers === rule.vers &&
      rule.sources.some((s) => s.url === url && s.archiveUrl === url)
    )
      return "exact-range";
    return;
  }
  if (registry === "declaration") return readDeclaration(rule, document, pointer);
  if (registry === "github-repository") {
    const repository = document as { full_name?: unknown };
    if (typeof repository?.full_name !== "string" || (type !== "gem" && type !== "swift")) return;
    const fullName = repository.full_name.toLowerCase();
    const own =
      type === "swift"
        ? swiftRepository(pkg) === fullName
        : gemRepository(name, { source_code_uri: `https://github.com/${fullName}` })?.repository === fullName;
    return own &&
      url === repositoryApiUrl(fullName) &&
      pointer === "/archived" &&
      json(document, pointer) === true &&
      rule.event === "end-of-life" &&
      rule.vers === ALL_VERSIONS[type]
      ? "all"
      : undefined;
  }
  if (registry !== type) return;
  const value = json(document, pointer);
  const source = new URL(url);
  switch (registry) {
    case "gem": {
      // The gem's metadata only binds it to a repository; the archive flag is a second, required reference.
      const declared = gemRepository(name, document as Parameters<typeof gemRepository>[1]);
      if (!declared || declared.pointer !== pointer || source.pathname !== `/api/v1/gems/${name}.json`) return;
      return rule.sources.some((cited) => cited.url === repositoryApiUrl(declared.repository)) ? "all" : undefined;
    }
    case "hackage": {
      const entry = value as { "deprecated-package"?: unknown; "in-favour-of"?: unknown } | undefined;
      const declared = entry?.["in-favour-of"];
      if (rule.event !== "deprecated" || entry?.["deprecated-package"] !== name || !Array.isArray(declared)) return;
      // A rule may name fewer successors than Hackage does, never another one.
      if (rule.replacements?.some((target) => !declared.includes(parsePurl(target.purl).name))) return;
      return "all";
    }
    case "npm": {
      if (rule.event !== "deprecated" || !text(value) || json(document, "/name") !== pkg) return;
      if (url === registryUrl(pkg) && pointer === "/deprecated") {
        const version = json(document, "/version");
        if (typeof version === "string") return [version];
      }
      if (url === packageMetadataUrl(pkg)) {
        const token = /^\/versions\/([^/]+)\/deprecated$/.exec(pointer)?.[1];
        const version = token?.replace(/~1/g, "/").replace(/~0/g, "~");
        if (version) return [version];
      }
      return;
    }
    case "pypi": {
      if (
        url === simpleUrl(pkg) &&
        pointer === "/project-status/status" &&
        typeof json(document, "/name") === "string"
      ) {
        if (simpleUrl(json(document, "/name") as string) !== url) return;
        const event = value === "archived" ? "end-of-life" : value === "quarantined" ? "removed" : value;
        if (event === rule.event && value !== "active") return "all";
      }
      if (
        source.pathname === `/pypi/${name}/json` &&
        /^\/info\/classifiers\/\d+$/.test(pointer) &&
        value === "Development Status :: 7 - Inactive" &&
        typeof json(document, "/info/name") === "string" &&
        simpleUrl(json(document, "/info/name") as string) === simpleUrl(name) &&
        rule.event === "deprecated"
      )
        return "all";
      if (url === simpleUrl(pkg) && rule.event === "removed") {
        const match = /^\/files\/(\d+)\/yanked$/u.exec(pointer);
        const files = (document as { files?: unknown }).files;
        if (!match || typeof json(document, "/name") !== "string" || !Array.isArray(files)) return;
        if (simpleUrl(json(document, "/name") as string) !== url) return;
        const file = files[Number(match[1])];
        if (!file || typeof file !== "object" || typeof (file as { filename?: unknown }).filename !== "string") return;
        if (!isPypiYanked(pypiYankMarker(file))) return;
        const version = pypiArtifactVersion((file as { filename: string }).filename, pkg);
        return version ? [version] : undefined;
      }
      return;
    }
    case "nuget": {
      const match = /^(.*\/catalogEntry)\/deprecation$/.exec(pointer);
      if (!match || rule.event !== "deprecated" || !value || typeof value !== "object") return;
      const reasons = json(document, `${pointer}/reasons`);
      const id = json(document, `${match[1]}/id`);
      const version = json(document, `${match[1]}/version`);
      if (
        (id === undefined || (typeof id === "string" && id.toLowerCase() === name.toLowerCase())) &&
        source.pathname.split("/")[3] === name.toLowerCase() &&
        typeof version === "string" &&
        Array.isArray(reasons) &&
        reasons.some((reason) => ["Legacy", "CriticalBugs", "Other"].includes(String(reason)))
      )
        return [version];
      return;
    }
    case "composer": {
      if (url === `https://repo.packagist.org/p2/${pkg}.json` && rule.event === "deprecated") {
        const path = `/packages/${pointerToken(pkg)}`;
        const versions = json(document, path);
        if (
          pointer.startsWith(path) &&
          /^\/\d+\/abandoned$/u.test(pointer.slice(path.length)) &&
          Array.isArray(versions)
        ) {
          const flag = abandonmentOf(versions);
          if (typeof flag === "object" && (flag.replacement ?? true) === value) return "all";
        }
      }
      if (rule.event !== "deprecated" || (value !== true && !text(value))) return;
      if (
        url === `https://packagist.org/packages/${pkg}.json` &&
        pointer === "/package/abandoned" &&
        json(document, "/package/name") === pkg
      )
        return "all";
      if (
        url === PACKAGIST_LIST_URL &&
        ["package", "packages"].some((key) => pointer === `/${key}/${pointerToken(pkg)}/abandoned`)
      )
        return "all";
      return;
    }
    case "golang": {
      const module = json(document, "/module/module");
      const version = /\/@v\/([^/]+)\.mod$/.exec(source.pathname)?.[1];
      if (
        !version ||
        typeof module !== "string" ||
        purlIdentity(goModulePurl(module)) !== rule.purl ||
        goModUrl(module, version) !== url ||
        rule.event !== "deprecated"
      )
        return;
      if (pointer === "/module/deprecated" && text(value)) return "all";
      if (pointer === "/retractions" && value === rule.vers) return "exact-range";
      return;
    }
    case "cargo": {
      if (
        pointer === "/id" &&
        typeof value === "string" &&
        url === rustSecUrl(value) &&
        rule.event === "deprecated" &&
        rustSecUnmaintained(document as Parameters<typeof rustSecUnmaintained>[0], value, name)
      )
        return "all";
      if (source.hostname === "index.crates.io" && url === cargoIndexUrl(name)) {
        const match = /^\/lines\/(\d+)\/yanked$/u.exec(pointer);
        if (!match || rule.event !== "removed" || value !== true) return;
        const line = json(document, `/lines/${match[1]}`) as
          | { name?: unknown; vers?: unknown; yanked?: unknown }
          | undefined;
        if (!line || typeof line.name !== "string" || line.name.toLowerCase() !== name.toLowerCase()) return;
        if (typeof line.vers !== "string" || line.yanked !== true || !isCanonicalCargoVersion(line.vers)) return;
        return [line.vers];
      }
      return;
    }
    case "maven": {
      const version = source.pathname.split("/").at(-2);
      const group = json(document, `${pointer}/group`) ?? namespace;
      const artifact = json(document, `${pointer}/artifact`) ?? name;
      if (
        namespace &&
        version &&
        url === pomUrl(namespace, name, version) &&
        pointer === "/project/distributionManagement/relocation" &&
        value &&
        (group !== namespace || artifact !== name) &&
        rule.event === "deprecated"
      )
        return [version];
      return;
    }
  }
}

// A version inventory and its pages or POMs are supporting captures from the same package endpoint.
export function recordsClaim(rule: RegistryV2Rule, url: string): boolean {
  if (rule.sources.some((source) => source.url === url || source.archiveUrl === url)) return true;
  const rolling = rollingPolicyOf(rule);
  if (rolling) return url === releasesUrl(rolling);
  const { type, name, namespace } = parsePurl(rule.purl);
  const sourceProvider = rule.sources.some((source) => provider(source.url) === type);
  if (!sourceProvider) return false;
  if (type === "nuget") {
    const index = registrationUrl(name);
    return url === index || url.startsWith(index.replace(/index\.json$/, "page/"));
  }
  if (type === "maven" && namespace) {
    const metadata = metadataUrl(namespace, name);
    if (url === metadata) return true;
    const version = new URL(url).pathname.split("/").at(-2);
    return !!version && url === pomUrl(namespace, name, version);
  }
  return false;
}

function publishedVersions(rule: RegistryV2Rule, captures: ReadonlyMap<string, Capture>): string[] {
  const component = parsePurl(rule.purl);
  const cited = (url: string) => recordsClaim(rule, url);
  switch (component.type) {
    case "npm": {
      const url = packageMetadataUrl(component.namespace ? `${component.namespace}/${component.name}` : component.name);
      const capture = cited(url) && captures.get(url);
      if (!capture) return [];
      const doc = JSON.parse(capture.body);
      if (typeof doc.versions !== "object" || !doc.versions || Array.isArray(doc.versions)) return [];
      return Object.keys(doc.versions);
    }
    case "nuget":
      return cited(registrationUrl(component.name))
        ? nugetInventory(component, captures).map(({ version }) => version)
        : [];
    case "maven": {
      if (!component.namespace) return [];
      const url = metadataUrl(component.namespace, component.name);
      const capture = cited(url) && captures.get(url);
      return capture ? mavenInventory(capture.body, component.namespace, component.name).versions : [];
    }
    case "pypi": {
      const pkg = component.namespace ? `${component.namespace}/${component.name}` : component.name;
      const url = simpleUrl(pkg);
      const capture = cited(url) && captures.get(url);
      return capture ? pypiSimpleVersions(capture.body, pkg) : [];
    }
    case "cargo": {
      const url = cargoIndexUrl(component.name);
      const capture = cited(url) && captures.get(url);
      if (!capture) return [];
      return cargoIndexDocument(capture.body).lines.flatMap((line) => {
        if (!line || typeof line !== "object") return [];
        const entry = line as { name?: unknown; vers?: unknown };
        return typeof entry.name === "string" &&
          entry.name.toLowerCase() === component.name.toLowerCase() &&
          typeof entry.vers === "string" &&
          isCanonicalCargoVersion(entry.vers)
          ? [entry.vers]
          : [];
      });
    }
    default:
      return [];
  }
}

export function registryClaim(
  rule: RegistryV2Rule,
  references: readonly ClaimReference[],
  captures: ReadonlyMap<string, Capture>,
): { reason?: string; packageWide: boolean; location?: string } {
  if (!references.length) return { reason: "No recorded registry flag pointer", packageWide: false };
  const versions = new Set<string>();
  let packageWide = false;
  let exactRange = false;
  try {
    for (const { url, sha256, pointer } of references) {
      const capture = captures.get(url);
      if (capture?.sha256 !== sha256 || !recordsClaim(rule, url))
        return { reason: `Missing or mismatched response SHA-256 for ${url}`, packageWide: false };
      if (!/^\/(?:[^~]|~[01])*$/.test(pointer))
        return { reason: `Invalid JSON pointer ${pointer}`, packageWide: false };
      const supported = readFlag(rule, url, pointer, claimDocument(url, capture.body));
      if (!supported) return { reason: `Flag ${url}#${pointer} does not support the claim`, packageWide: false };
      if (supported === "all") packageWide = true;
      else if (supported === "exact-range") exactRange = true;
      else for (const version of supported) versions.add(version);
    }
    const { type } = parsePurl(rule.purl);
    if ((type === "gem" || type === "swift") && !references.some(({ url }) => provider(url) === "github-repository"))
      return { reason: "No recorded repository archive flag", packageWide: false };
    const range = parseVers(rule.vers);
    validateVersVersions(range);
    if (!packageWide && !exactRange) {
      const compare = versionScheme(range.scheme).compare;
      const flagged = (version: string) =>
        versions.has(version) || [...versions].some((observed) => compare(observed, version) === 0);
      const exact =
        range.constraints.length > 0 &&
        range.constraints.every(({ comparator, version }) => comparator === "=" && flagged(version));
      if (!exact) {
        const published = range.all ? [] : publishedVersions(rule, captures);
        const affected = published.filter((version) => versContains(range, version));
        if (
          !affected.length ||
          !affected.every(flagged) ||
          range.constraints.some(({ version }) => !published.some((observed) => compare(observed, version) === 0))
        )
          return { reason: "Recorded flags do not cover the claimed VERS range", packageWide };
      }
    }
    return { packageWide, location: references.map(({ url, pointer }) => `${url}#${pointer}`).join(", ") };
  } catch {
    return { reason: "Malformed registry response, identity or range", packageWide: false };
  }
}

/** Return the RFC 6901 locations an importer could have used, with text formats projected by claimDocument. */
export function recordedClaimPointers(url: string, body: string): string[] {
  const registry = provider(url);
  if (!registry) return [];
  let document: unknown;
  try {
    document = claimDocument(url, body);
  } catch {
    return [];
  }
  if (registry === "security-md")
    return (document as ReturnType<typeof policyDocument>).rows.flatMap((row, i) =>
      row.supported ? [] : [`/rows/${i}`],
    );
  if (registry === "declaration") {
    const lines = (document as { lines?: unknown })?.lines;
    if (!Array.isArray(lines)) return [];
    return lines
      .flatMap((line, index) =>
        Object.keys(milestones).flatMap((key) => {
          const value = (line as Record<string, unknown> | null)?.[key];
          if (value === undefined) return [];
          return [`/lines/${index}/${key}${typeof value === "object" ? "/date" : ""}`];
        }),
      )
      .sort();
  }
  if (registry === "github-repository") return (document as { archived?: unknown })?.archived ? ["/archived"] : [];
  if (registry === "gem") return ["/source_code_uri", "/homepage_uri"];
  if (registry === "hackage") return Array.isArray(document) ? document.map((_, index) => `/${index}`) : [];
  const pointers: string[] = [];
  const visit = (value: unknown, path: string, key: string) => {
    if (value === undefined || value === null || value === false) return;
    if (
      ["deprecated", "deprecation", "abandoned", "relocation"].includes(key) ||
      (registry === "golang" && path === "/retractions") ||
      (registry === "cargo" && path === "/id") ||
      (registry === "cargo" && /^\/lines\/\d+\/yanked$/u.test(path)) ||
      path === "/project-status/status" ||
      (registry === "pypi" && /^\/files\/\d+\/yanked$/u.test(path)) ||
      (path.startsWith("/info/classifiers/") && value === "Development Status :: 7 - Inactive")
    ) {
      pointers.push(path);
      return;
    }
    if (typeof value === "object") {
      for (const [child, entry] of Object.entries(value)) visit(entry, `${path}/${pointerToken(child)}`, child);
    }
  };
  visit(document, "", "");
  return pointers.sort();
}

export function matchingClaimReferences(
  rule: RegistryV2Rule,
  captures: ReadonlyMap<string, Capture>,
): ClaimReference[] {
  // A derived policy date reads publication times; deprecation flags in that listing are another claim.
  if (rollingPolicyOf(rule)) return [];
  return [...captures].flatMap(([url, capture]) => {
    if (!provider(url) || !recordsClaim(rule, url)) return [];
    const pointers = recordedClaimPointers(url, capture.body);
    if (!pointers.length) return [];
    const document = claimDocument(url, capture.body);
    return pointers
      .filter((pointer) => {
        const supported = readFlag(rule, url, pointer, document);
        return (
          supported === "all" ||
          supported === "exact-range" ||
          supported?.some((version) => versContains(rule.vers, version))
        );
      })
      .map((pointer) => ({ url, sha256: capture.sha256, pointer }));
  });
}
