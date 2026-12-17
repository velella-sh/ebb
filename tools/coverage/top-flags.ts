import { ImporterError } from "../importers/types.js";
import { HttpBodyError, httpTransport, retryHttp, retrySeconds } from "../importers/kit/http.js";
import { setTimeout as delay } from "node:timers/promises";
import type { PackageRegistry, TopList, TopPackage } from "./top-lists.js";
import { registryUrl } from "../importers/npm.js";
import { normalizeProject, simpleUrl } from "../importers/pypi.js";

export const npmFlag = "deprecated";
export const pypiFlags = ["archived", "deprecated", "quarantined"] as const;
type ProjectStatus = (typeof pypiFlags)[number];

export interface FlagObservation extends TopPackage {
  url: string;
  checkedAt: string;
  version?: string;
  versionUrl?: string;
  versionCheckedAt?: string;
  flag?: { status: ProjectStatus; text: string };
  unavailable?: "not-found" | "no-status";
}

interface PublicResponse {
  body: string;
  status: number;
  fetchedAt: string;
}

export async function readPublic(
  url: string,
  accept?: string,
  allowMissing = false,
  beforeRequest?: () => Promise<void>,
  transport = httpTransport(),
): Promise<PublicResponse> {
  let result: Awaited<ReturnType<typeof transport.read>>;
  try {
    result = await retryHttp(
      async () => {
        await beforeRequest?.();
        return transport.read(
          url,
          {
            ...(accept ? { headers: { Accept: accept } } : {}),
            redirect: "error",
          },
          30_000,
          allowMissing,
        );
      },
      {
        attempts: 3,
        wait: transport.wait,
        retryBody: false,
      },
    );
  } catch (error) {
    if (error instanceof HttpBodyError || error instanceof ImporterError) throw error;
    throw new Error(`Request failed for ${url}.`, { cause: error });
  }
  const { response, body } = result;
  if (
    (response.status === 429 || response.status >= 500) &&
    retrySeconds(response.headers.get("retry-after"), 0) > 120
  ) {
    throw new Error(`HTTP ${response.status} for ${url}; Retry-After exceeds 120 seconds.`);
  }
  if (!response.ok && !(allowMissing && response.status === 404)) {
    throw new Error(`HTTP ${response.status} for ${url}.`);
  }
  return { body, status: response.status, fetchedAt: new Date().toISOString() };
}

function evidence(body: string, url: string): Record<string, unknown> {
  const result = JSON.parse(body);
  if (!result || typeof result !== "object" || Array.isArray(result)) throw new Error(`Invalid JSON at ${url}.`);
  return result as Record<string, unknown>;
}

export function parseFlag(
  registry: PackageRegistry,
  packageEntry: TopPackage,
  url: string,
  response: PublicResponse,
): FlagObservation {
  const base = { ...packageEntry, url, checkedAt: response.fetchedAt };
  if (response.status === 404) return { ...base, unavailable: "not-found" };
  const manifest = evidence(response.body, url);
  const registryName = manifest.name;
  if (
    typeof registryName !== "string" ||
    (registry === "npm" ? registryName.toLowerCase() : normalizeProject(registryName)) !== packageEntry.name
  ) {
    throw new Error(`Unexpected package name at ${url}.`);
  }
  if (registry === "npm") {
    const { version, deprecated } = manifest;
    if (typeof version !== "string" || !version) throw new Error(`Missing latest version at ${url}.`);
    const text = typeof deprecated === "string" ? deprecated.trim() : "";
    return { ...base, version, ...(text ? { flag: { status: npmFlag, text } } : {}) };
  }
  const projectStatus = manifest["project-status"] as { status?: string; reason?: unknown } | undefined;
  const status = projectStatus?.status;
  if (status === "active") return base;
  if (status !== "archived" && status !== "deprecated" && status !== "quarantined") {
    return { ...base, unavailable: "no-status" };
  }
  const reason = typeof projectStatus?.reason === "string" ? projectStatus.reason.trim() : "";
  return { ...base, flag: { status, text: reason || status } };
}

async function readFlag(registry: PackageRegistry, entry: TopPackage): Promise<FlagObservation> {
  const npm = registry === "npm";
  const url = npm ? registryUrl(entry.name) : simpleUrl(entry.name);
  const observation = parseFlag(
    registry,
    entry,
    url,
    await readPublic(url, npm ? undefined : "application/vnd.pypi.simple.v1+json", true),
  );
  if (npm || !observation.flag) return observation;
  // A project-level marker does not designate a version. Use PyPI's latest exposed release for the range check.
  const versionUrl = `https://pypi.org/pypi/${entry.name}/json`;
  const response = await readPublic(versionUrl, undefined, true);
  const result = response.status === 404 ? undefined : evidence(response.body, versionUrl);
  const info = result?.info as { name?: unknown; version?: unknown } | undefined;
  if (
    result !== undefined &&
    (typeof info?.name !== "string" ||
      normalizeProject(info.name) !== entry.name ||
      typeof info.version !== "string" ||
      !info.version)
  ) {
    throw new Error(`Invalid project version metadata at ${versionUrl}.`);
  }
  const version = info?.version;
  return {
    ...observation,
    versionUrl,
    versionCheckedAt: response.fetchedAt,
    ...(typeof version === "string" ? { version } : {}),
  };
}

export async function scanFlags(list: TopList): Promise<FlagObservation[]> {
  const observations: FlagObservation[] = [];
  for (let index = 0; index < list.packages.length; index += 4) {
    const group = list.packages.slice(index, index + 4);
    const [results] = await Promise.all([
      Promise.all(group.map((entry) => readFlag(list.registry, entry))),
      delay(400),
    ]);
    observations.push(...results);
  }
  return observations;
}
