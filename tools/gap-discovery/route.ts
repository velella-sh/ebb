import { ACTION_NAME } from "../importers/github-actions.js";
import { PUB_PACKAGE_NAME } from "../importers/dart-1.js";
import { parsePurl } from "../../src/purl.js";
import { importerManifest } from "../importers/manifest.js";
import { NPM_NAME } from "../importers/npm.js";
import { NUGET_PACKAGE_ID } from "../importers/nuget-deprecation.js";
import { PYPI_NAME, normalizeProject } from "../importers/pypi.js";
import { MAVEN_COORDINATE } from "../importers/maven-candidates.js";
import { isComposerPackageName } from "../importers/packagist-list.js";
import { isGoModule } from "../importers/go-mod.js";
import type { Discovery } from "./collect.js";

export function candidateName(purl: string) {
  const { type, name, namespace } = parsePurl(purl);
  const full = namespace ? namespace + "/" + name : name;
  switch (type) {
    case "pub":
      return PUB_PACKAGE_NAME.test(full) ? full : undefined;
    case "cargo":
      return /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(full) ? full : undefined;
    case "github":
      return ACTION_NAME.test(full) && namespace && /^[a-z0-9-]+$/.test(namespace) && /^[a-z0-9_-]/.test(name)
        ? full
        : undefined;
    case "npm":
      return NPM_NAME.test(full) ? full.toLowerCase() : undefined;
    case "nuget":
      return NUGET_PACKAGE_ID.test(full) ? full : undefined;
    case "composer":
      return isComposerPackageName(full) ? full : undefined;
    case "golang":
      return namespace && isGoModule(full) ? full : undefined;
    case "maven":
      return namespace && MAVEN_COORDINATE.test(namespace) && MAVEN_COORDINATE.test(name)
        ? namespace + ":" + name
        : undefined;
    case "pypi":
      return PYPI_NAME.test(full) ? normalizeProject(full) : undefined;
  }
}

export interface Candidate extends Discovery {
  importer: string;
  name: string;
  downloads?: number;
}
export interface Excluded extends Discovery {
  reason: "no-importer" | "below-floor" | "out-of-scope" | "downloads-unavailable";
  downloads?: number;
}

export function route(gap: Discovery, downloads?: number): Candidate | Excluded {
  const { type } = parsePurl(gap.purl);
  const entry = importerManifest.find((row) => row.discovery?.type === type);
  if (!entry) return { ...gap, reason: "no-importer" };
  const name = candidateName(gap.purl);
  if (!name) return { ...gap, reason: "out-of-scope" };
  const floor = entry.discovery?.floor;
  if (floor !== undefined) {
    if (downloads === undefined || !Number.isSafeInteger(downloads) || downloads < 0)
      return { ...gap, reason: "downloads-unavailable" };
    if (downloads < floor) return { ...gap, reason: "below-floor", downloads };
    return { ...gap, importer: entry.id, name, downloads };
  }
  return { ...gap, importer: entry.id, name };
}
