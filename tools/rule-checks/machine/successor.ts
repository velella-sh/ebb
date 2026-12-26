import { PAGE_URL as APPLE_PAGE_URL, parseNotices } from "../../importers/apple-submission-rules.js";
import { RUNNER_IMAGES_README_URL } from "../../importers/runner-images.js";
import { runnerRelease } from "./runner.js";
import { formatPurl, parsePurl, purlIdentity } from "../../../src/purl.js";
import type { RegistryV2Rule } from "../../../src/registry.js";
import { parseVers, validateVersVersions, versionScheme, versContains } from "../../../src/vers.js";
import { helmIndexUrl, readHelmIndex } from "../../importers/helm-deprecated.js";
import { preferredUrl } from "../../importers/hackage-deprecations.js";
import { goModUrl, goModulePurl, isGoModule, latestUrl, moduleInfo } from "../../importers/go-mod.js";
import { observedTags } from "../../importers/container-tags.js";
import { metadataUrl, pomUrl, relocationOf } from "../../importers/java-2.js";
import { NPM_NAME, packageMetadataUrl, purlFor, registryUrl } from "../../importers/npm.js";
import { NUGET_PACKAGE_ID, registrationUrl } from "../../importers/nuget-deprecation.js";
import { isComposerPackageName } from "../../importers/packagist-list.js";
import { normalizeProject, PYPI_NAME } from "../../importers/pypi.js";
import type { Capture } from "./claim.js";

type Component = ReturnType<typeof parsePurl>;
type Target = { purl: string; vers?: string };
type Release = { version: string; retired?: boolean };
type Verdict = { result: "pass" | "fail" | "skipped"; reason?: string };

function barePurl(type: string, value: string): string | undefined {
  switch (type) {
    case "npm":
      return NPM_NAME.test(value) ? purlFor(value) : undefined;
    case "pypi":
      return PYPI_NAME.test(value) ? formatPurl({ type, name: normalizeProject(value) }) : undefined;
    case "nuget":
    case "cargo":
      return NUGET_PACKAGE_ID.test(value) ? formatPurl({ type, name: value }) : undefined;
    case "composer":
    case "golang": {
      if (!(type === "composer" ? isComposerPackageName(value) : isGoModule(value))) return;
      const slash = value.lastIndexOf("/");
      return formatPurl({ type, namespace: value.slice(0, slash), name: value.slice(slash + 1) });
    }
    case "maven": {
      const match = /^([\w.-]+):([\w.-]+)$/.exec(value);
      if (match) return formatPurl({ type, namespace: match[1]!, name: match[2]! });
    }
  }
}

function targets(rule: RegistryV2Rule): Target[] {
  if (rule.replacements?.length) return rule.replacements;
  if (!rule.replacement) return [];
  const value = rule.replacement.trim();
  return [{ purl: value.startsWith("pkg:") ? value : (barePurl(parsePurl(rule.purl).type, value) ?? value) }];
}

function packageName({ namespace, name }: Component) {
  return namespace ? `${namespace}/${name}` : name;
}

function helmRepository({ type, namespace }: Component): string | undefined {
  return type === "generic" ? /^helm-chart\/([^/]+)$/u.exec(namespace ?? "")?.[1] : undefined;
}

function endpoints(component: Component): string[] {
  const pkg = packageName(component);
  switch (component.type) {
    case "gem":
      return !component.namespace && /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/u.test(pkg)
        ? [`https://rubygems.org/api/v1/gems/${pkg}.json`]
        : [];
    case "npm":
      return [registryUrl(pkg), packageMetadataUrl(pkg)];
    case "pypi":
      return [`https://pypi.org/pypi/${component.name}/json`];
    case "nuget":
      return [registrationUrl(component.name)];
    case "hackage":
      return [preferredUrl(component.name)];
    case "composer":
      return [`https://packagist.org/packages/${pkg}.json`];
    case "golang":
      return [latestUrl(pkg)];
    case "cargo":
      return [`https://crates.io/api/v1/crates/${encodeURIComponent(component.name)}`];
    case "docker":
      return component.namespace === "library" && /^[a-z0-9][a-z0-9._-]*$/u.test(component.name)
        ? [`https://raw.githubusercontent.com/docker-library/official-images/master/library/${component.name}`]
        : [];
    case "maven":
      return component.namespace ? [metadataUrl(component.namespace, component.name)] : [];
    default: {
      if (component.namespace === "github-runner") return [RUNNER_IMAGES_README_URL];
      const repository = helmRepository(component);
      const index = repository && helmIndexUrl(repository);
      return index ? [index] : [];
    }
  }
}

function goCaptureModule(url: string, component: Component): string | undefined {
  const match = /^https:\/\/proxy\.golang\.org\/(.+)\/(?:@latest|@v\/[^/]+\.mod)$/.exec(url);
  const module = match?.[1]?.replace(/!([a-z])/g, (_, letter: string) => letter.toUpperCase());
  if (module && isGoModule(module) && purlIdentity(goModulePurl(module)) === purlIdentity(component)) return module;
  return undefined;
}

export function successorEvidenceUrls(rule: RegistryV2Rule): string[] {
  return [
    ...new Set(
      targets(rule).flatMap(({ purl }) => {
        if (!purl.startsWith("pkg:")) return [];
        return endpoints(parsePurl(purl)).slice(0, 1);
      }),
    ),
  ];
}

export function recordsSuccessor(rule: RegistryV2Rule, url: string): boolean {
  return targets(rule).some(({ purl }) => {
    if (!purl.startsWith("pkg:")) return false;
    const component = parsePurl(purl);
    const [endpoint, alternate] = endpoints(component);
    if (url === endpoint || url === alternate) return true;
    if (!endpoint) return false;
    if (component.type === "nuget") return url.startsWith(endpoint.replace(/index\.json$/, "page/"));
    if (component.type === "golang") return !!goCaptureModule(url, component);
    return (
      component.type === "maven" && url.startsWith(endpoint.replace(/maven-metadata\.xml$/, "")) && url.endsWith(".pom")
    );
  });
}

function latest(scheme: string, versions: Release[]): Release | undefined {
  const compare = versionScheme(scheme).compare;
  return versions.reduce<Release | undefined>((best, item) => {
    compare(item.version, item.version);
    return !best || compare(item.version, best.version) > 0 ? item : best;
  }, undefined);
}

export function mavenInventory(body: string, group: string, artifact: string) {
  const match = (pattern: RegExp) => pattern.exec(body)?.[1]?.trim();
  if (
    match(/<groupId>\s*([^<>]+?)\s*<\/groupId>/) !== group ||
    match(/<artifactId>\s*([^<>]+?)\s*<\/artifactId>/) !== artifact
  )
    throw new Error("Unrelated Maven metadata");
  return {
    release: match(/<release>\s*([^<>]+?)\s*<\/release>/),
    versions: [...body.matchAll(/<version>\s*([^<\s]+)\s*<\/version>/g)].map((item) => item[1]!),
  };
}

export function nugetInventory(component: Component, captures: ReadonlyMap<string, Capture>): Release[] {
  const url = registrationUrl(component.name);
  const capture = captures.get(url);
  if (!capture) return [];
  const doc = JSON.parse(capture.body);
  if (!Array.isArray(doc.items)) throw new Error("Invalid NuGet index");
  const versions: Release[] = [];
  for (const page of doc.items) {
    const link = page["@id"];
    const pageBody =
      typeof link === "string" && link.startsWith(url.replace(/index\.json$/, "page/"))
        ? captures.get(link)?.body
        : undefined;
    const items = page.items ?? (pageBody && JSON.parse(pageBody).items);
    if (!Array.isArray(items)) throw new Error("Missing NuGet page");
    for (const { catalogEntry } of items) {
      if (
        !catalogEntry ||
        typeof catalogEntry.version !== "string" ||
        (catalogEntry.id !== undefined && String(catalogEntry.id).toLowerCase() !== component.name.toLowerCase())
      )
        throw new Error("Invalid NuGet catalog entry");
      if (catalogEntry.listed !== false)
        versions.push({ version: catalogEntry.version, retired: !!catalogEntry.deprecation });
    }
  }
  return versions;
}

/** Apple publishes no SDK index; the accepted major its upload notice names is the evidence for a successor. */
function appleSdkRelease(component: Component, captures: ReadonlyMap<string, Capture>): Release | undefined {
  const platform = /^(ios|ipados|tvos|visionos|watchos)-sdk$/u.exec(component.name)?.[1];
  const page = captures.get(APPLE_PAGE_URL);
  if (component.type !== "generic" || !platform || !page) return;
  const major = parseNotices(page.body).notices.find(({ sdks }) => sdks[platform])?.sdks[platform];
  return major ? { version: `${major}.0.0`, retired: false } : undefined;
}

function release(component: Component, captures: ReadonlyMap<string, Capture>, range?: string): Release | undefined {
  const apple = appleSdkRelease(component, captures);
  if (apple) return apple;
  if (component.namespace === "github-runner") return runnerRelease(component, captures);
  const [url, alternate] = endpoints(component);
  if (!url) return;
  const capture =
    captures.get(url) ??
    (alternate ? captures.get(alternate) : undefined) ??
    (component.type === "golang"
      ? [...captures.values()].find((item) => item.url.endsWith("/@latest") && goCaptureModule(item.url, component))
      : undefined);
  if (!capture) return;
  const repository = helmRepository(component);
  if (repository) {
    const [chart] = readHelmIndex(repository, [component.name], capture.body);
    return chart?.newest && { version: chart.newest.version, retired: chart.affected === "all" };
  }
  const pkg = packageName(component);
  if (component.type === "docker") {
    if ((capture.finalUrl ?? capture.url) !== url) return;
    const versions = observedTags(capture.body, component.name).filter(
      ({ version }) => !range || versContains(range, version),
    );
    return latest("semver", versions);
  }
  if (component.type === "maven") {
    const group = component.namespace!;
    const { release, versions } = mavenInventory(capture.body, group, component.name);
    // A relocation that pins a version is judged at that version, not at the newest one.
    const inRange = versions.filter((version) => !range || versContains(range, version));
    const version =
      (release && inRange.includes(release) ? release : undefined) ??
      latest(
        "maven",
        inRange.map((version) => ({ version })),
      )?.version;
    if (!version) throw new Error("No published Maven version");
    const pom = captures.get(pomUrl(group, component.name, version));
    const relocation = pom && relocationOf(pom.body);
    return {
      version,
      retired:
        !!relocation &&
        ((relocation.group ?? group) !== group || (relocation.artifact ?? component.name) !== component.name),
    };
  }
  const doc = JSON.parse(capture.body);
  switch (component.type) {
    case "gem":
      if ((capture.finalUrl ?? capture.url) !== url || doc.name !== pkg || typeof doc.version !== "string")
        throw new Error("Unrelated RubyGems response");
      versionScheme("gem").compare(doc.version, doc.version);
      return { version: doc.version, retired: !!doc.yanked };
    case "npm": {
      const version = doc["dist-tags"]?.latest ?? doc.version;
      if (doc.name !== pkg || typeof version !== "string") throw new Error();
      return { version, retired: !!(doc.deprecated || doc.versions?.[version]?.deprecated) };
    }
    case "pypi":
      if (
        typeof doc.info?.name !== "string" ||
        normalizeProject(doc.info.name) !== component.name ||
        typeof doc.info.version !== "string"
      )
        throw new Error();
      return {
        version: doc.info.version,
        retired: doc.info.classifiers?.includes("Development Status :: 7 - Inactive") === true,
      };
    case "hackage": {
      const versions = doc["normal-version"];
      if ((capture.finalUrl ?? capture.url) !== url || !Array.isArray(versions)) throw new Error();
      // Package deprecation of a successor is judged by its own rules, not by this version list.
      return latest(
        "intdot",
        versions.map((version: string) => ({ version })),
      );
    }
    case "nuget":
      return latest(
        "nuget",
        nugetInventory(component, captures).filter(({ version }) => !range || versContains(range, version)),
      );
    case "composer": {
      if (doc.package?.name !== pkg || typeof doc.package.versions !== "object" || !doc.package.versions)
        throw new Error();
      const versions: Release[] = Object.values(doc.package.versions).flatMap((raw) => {
        const { version, version_normalized, abandoned } = raw as {
          version?: string;
          version_normalized?: string;
          abandoned?: boolean | string;
        };
        if (typeof version !== "string" || !/^v?\d+(?:\.\d+){0,3}(?:[-+][\w.-]+)?$/i.test(version)) return [];
        const normalized = (version_normalized ?? version)
          .replace(/^v/i, "")
          .replace(/^(\d+\.\d+\.\d+)\.0(?=[-+]|$)/, "$1");
        const split = /^(\d+(?:\.\d+){0,2})(.*)$/.exec(normalized);
        if (!split) return [];
        const semantic = [...split[1]!.split("."), "0", "0"].slice(0, 3).join(".") + split[2];
        try {
          versionScheme("composer").compare(semantic, semantic);
        } catch {
          return [];
        }
        return [{ version: semantic, retired: !!(abandoned || doc.package.abandoned) }];
      });
      return latest("composer", versions);
    }
    case "golang": {
      if (typeof doc.Version !== "string") throw new Error();
      versionScheme("golang").compare(doc.Version, doc.Version);
      const module = goCaptureModule(capture.url, component) ?? pkg;
      const manifest = captures.get(goModUrl(module, doc.Version));
      const info = manifest ? moduleInfo(manifest.body) : undefined;
      if (manifest && info?.module.toLowerCase() !== pkg.toLowerCase()) throw new Error();
      return { version: doc.Version, retired: !!info?.deprecated };
    }
    case "cargo": {
      const version = doc.crate?.max_stable_version ?? doc.crate?.newest_version;
      if (doc.crate?.id !== component.name || typeof version !== "string" || !Array.isArray(doc.versions))
        throw new Error();
      const entry = doc.versions.find((item: { num?: string }) => item.num === version);
      if (!entry || typeof entry.yanked !== "boolean") throw new Error();
      return { version, retired: entry.yanked };
    }
  }
}

const retired = new Set(["deprecated", "end-of-life", "end-of-support", "removed"]);
const failed = (reason: string): Verdict => ({ result: "fail", reason });
const skipped = (reason: string): Verdict => ({ result: "skipped", reason });

export function successorGate(
  rule: RegistryV2Rule,
  byPurl: ReadonlyMap<string, RegistryV2Rule[]>,
  captures: ReadonlyMap<string, Capture>,
  supportedManaged: (target: Target) => boolean = () => false,
): Verdict {
  for (const target of targets(rule)) {
    if (!target.purl.startsWith("pkg:")) {
      // Generic advice is not a successor claim when the rule records that the vendor names none.
      if (rule.noSuccessor) continue;
      return skipped("Free-form successor has no verifiable PURL");
    }
    let component: Component;
    try {
      component = parsePurl(target.purl);
    } catch {
      return failed("Invalid successor PURL");
    }
    if (target.vers) {
      try {
        validateVersVersions(parseVers(target.vers));
      } catch {
        return failed(`Invalid successor VERS: ${target.vers}`);
      }
    }
    const identity = purlIdentity(component);
    // A source rule removes an API, not its component: another API of the same component is a live successor.
    if (rule.usageScope === "source" && identity === purlIdentity(rule.purl)) continue;
    const related = byPurl.get(identity) ?? [];
    if (supportedManaged(target)) continue;
    let newest: Release | undefined;
    try {
      newest = release(component, captures, target.vers);
    } catch {
      return failed(`Malformed successor registry response for ${identity}`);
    }
    if (!newest && component.type === "docker")
      return failed(`Official Docker Image has no published tag for ${target.vers ?? identity}`);
    if (!newest && component.type === "nuget" && target.vers && captures.has(registrationUrl(component.name)))
      return failed(`NuGet has no listed successor release in ${target.vers}`);
    if (!newest && !related.length) return failed(`Successor ${identity} has no registry evidence`);
    if (newest?.retired) return failed(`Latest successor release is deprecated or withdrawn: ${identity}`);
    const ending = related.filter(({ event }) => retired.has(event));
    const deprecated = ending.find(
      (other) => parseVers(other.vers).all || (newest && versContains(other.vers, newest.version)),
    );
    if (deprecated) return failed(`Successor ${identity} is covered by ${deprecated.id}`);
    if (!newest && ending.length) return skipped(`Newest successor release is unknown: ${identity}`);
    if (newest && target.vers && !versContains(target.vers, newest.version))
      return failed(`Latest successor release ${newest.version} is outside ${target.vers}`);
  }
  return { result: "pass" };
}
