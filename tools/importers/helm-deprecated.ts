import { noDeadline } from "./registry-text.js";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { parse } from "yaml";
import { compareStrictSemver, isValidStrictSemver } from "../../src/vers/semver.js";
import { isoDate } from "./canonical.js";
import { githubHelmPublishers } from "./selection/helm-publishers.js";
import type { HelmSelection } from "./selection/helm-top.js";
import type { DraftRule, Importer, ImporterContext } from "./types.js";

// Reviewed publisher locations. An Artifact Hub result cannot add to this allowlist.
const APPROVED_PUBLISHERS = {
  ...Object.fromEntries(githubHelmPublishers.map(([name, url]) => [name, url])),
  argo: "https://argoproj.github.io/argo-helm",
  "atlassian-data-center": "https://atlassian.github.io/data-center-helm-charts",
  aws: "https://aws.github.io/eks-charts",
  bitnami: "https://charts.bitnami.com/bitnami",
  "cert-manager": "https://charts.jetstack.io",
  "community-charts": "https://community-charts.github.io/helm-charts",
  deliveryhero: "https://raw.githubusercontent.com/deliveryhero/helm-charts/refs/heads/master/",
  elastic: "https://helm.elastic.co",
  grafana: "https://grafana.github.io/helm-charts",
  groundhog2k: "https://groundhog2k.github.io/helm-charts/",
  hashicorp: "https://helm.releases.hashicorp.com",
  "ingress-nginx": "https://kubernetes.github.io/ingress-nginx",
  "istio-official": "https://istio-release.storage.googleapis.com/charts",
  kubelauncher: "https://kubelauncher.github.io/charts",
  "prometheus-community": "https://prometheus-community.github.io/helm-charts",
  stevehipwell: "https://stevehipwell.github.io/helm-charts/",
  victoriametrics: "https://victoriametrics.github.io/helm-charts/",
};

// Publisher-confirmed index migrations. Never follow a cross-origin redirect from a discovered URL.
const PUBLISHER_INDEXES: Readonly<Record<string, string>> = {
  "https://charts.bitnami.com/bitnami": "https://repo.broadcom.com/bitnami-files/index.yaml",
  "https://stevehipwell.github.io/helm-charts/": "https://steve.hipwell.xyz/helm-charts/index.yaml",
};

/** The index of an allowlisted publisher, or undefined for a repository name outside the allowlist. */
export function helmIndexUrl(repository: string): string | undefined {
  const approved: Readonly<Record<string, string>> = APPROVED_PUBLISHERS;
  return Object.hasOwn(approved, repository) ? indexUrl(approved[repository]!) : undefined;
}

function indexUrl(publisher: string): string {
  return PUBLISHER_INDEXES[publisher] ?? `${publisher.replace(/\/$/u, "")}/index.yaml`;
}

interface Release {
  version: string;
  deprecated: boolean;
  created?: string;
  description?: string;
}
export interface HelmObservation {
  repository: string;
  name: string;
  newest?: Release;
  affected?: "all" | string[];
  successor?: string;
  reason?: string;
}
export interface HelmEvidence {
  selectionDate: string;
  indexes: { repository: string; url: string; sha256: string }[];
  observations: HelmObservation[];
}

const versionText = (version: unknown) =>
  typeof version === "string" && isValidStrictSemver(version) ? version : undefined;
const release = (entry: Record<string, unknown> | null): Release | undefined => {
  const version = versionText(entry?.version);
  if (!version || (entry?.deprecated !== undefined && typeof entry.deprecated !== "boolean")) return undefined;
  const created =
    typeof entry?.created === "string" && Number.isFinite(Date.parse(entry.created)) ? entry.created : undefined;
  const description = typeof entry?.description === "string" ? entry.description : undefined;
  return {
    version,
    deprecated: entry?.deprecated === true,
    ...(created ? { created } : {}),
    ...(description ? { description } : {}),
  };
};

function releases(value: unknown): Release[] | undefined {
  if (!Array.isArray(value) || !value.length) return undefined;
  const entries = value.map(release);
  if (!entries.every((entry): entry is Release => entry !== undefined)) return undefined;
  const sorted = entries.sort((a, b) => compareStrictSemver(b.version, a.version));
  if (
    sorted.some((entry, index) => {
      const prior = sorted[index - 1];
      return prior && compareStrictSemver(entry.version, prior.version) === 0 && entry.deprecated !== prior.deprecated;
    })
  )
    return undefined;
  return sorted;
}

function replacement(
  repository: string,
  name: string,
  description: string,
  index: Record<string, unknown>,
): string | undefined {
  const matches = [
    ...description.matchAll(
      /\b(?:use|migrate to|replaced by)\s+[`'"]?([a-z0-9._-]+\/[a-z0-9._-]+)[`'"]?(?![a-z0-9._/-])/giu,
    ),
  ];
  const names = new Set(
    matches.flatMap(([, target]) => {
      const [targetRepo, targetName] = target!.split("/");
      return targetRepo === repository && targetName ? [targetName] : [];
    }),
  );
  for (const [, target] of description.matchAll(
    /\b(?:use|migrate to|replaced by)\s+(?:the\s+)?[`'"]?([a-z0-9._-]+)[`'"]?\s+chart\b/giu,
  )) {
    if (target) names.add(target);
  }
  for (const target of names) {
    if (target === name || releases(index[target])?.[0]?.deprecated !== false) names.delete(target);
  }
  return names.size === 1 ? [...names][0] : undefined;
}

export function readHelmIndex(repository: string, selected: readonly string[], text: string): HelmObservation[] {
  const index = (parse(text) as { entries?: unknown } | null)?.entries;
  if (!index || typeof index !== "object" || Array.isArray(index))
    throw new Error("Missing entries in publisher index.yaml.");
  const entries = index as Record<string, unknown>;
  return selected.map((name) => {
    const chart = { repository, name };
    const versions = releases(Object.hasOwn(entries, name) ? entries[name] : undefined);
    const latest = versions?.[0];
    if (!versions || !latest || !latest.created)
      return { ...chart, reason: "No unambiguous newest chart entry with a creation timestamp" };
    const flagged = versions.filter(({ deprecated }) => deprecated);
    const { description: _description, ...newest } = latest;
    if (!flagged.length) return { ...chart, newest };
    const reasons = new Set(
      flagged.map(({ description }) => replacement(repository, name, description ?? "", entries)),
    );
    const successor = reasons.size === 1 ? [...reasons][0] : undefined;
    return {
      ...chart,
      newest,
      affected: latest.deprecated ? "all" : [...new Set(flagged.map(({ version }) => version.split("+")[0]!))],
      ...(successor ? { successor } : {}),
    };
  });
}

/** Only pass independently reviewed publisher URLs. Artifact Hub's repository field is discovery input. */
export async function collectHelmEvidence(
  selection: HelmSelection,
  approvedPublishers: Readonly<Record<string, string>>,
  context: ImporterContext,
): Promise<HelmEvidence> {
  const indexes: HelmEvidence["indexes"] = [];
  const observations: HelmObservation[] = [];
  const chartNames = new Map<string, string[]>();
  for (const [repository, name] of selection.charts) {
    const names = chartNames.get(repository) ?? [];
    names.push(name);
    chartNames.set(repository, names);
  }
  const groups = [...chartNames];
  for (let offset = 0; offset < groups.length; offset += 8) {
    // Limit simultaneous publisher requests and retain selection order when requests finish out of order.
    const batch = await Promise.all(
      groups.slice(offset, offset + 8).map(async ([repository, names]) => {
        const discovered = selection.repositories[repository];
        const approved = Object.hasOwn(approvedPublishers, repository) ? approvedPublishers[repository] : undefined;
        let reason: string;
        if (approved && approved === discovered && approved.startsWith("https://")) {
          const url = indexUrl(approved);
          try {
            const text = await context.fetchText(url, { redirect: "same-origin" });
            const observed = readHelmIndex(repository, names, text);
            return {
              index: { repository, url, sha256: createHash("sha256").update(text).digest("hex") },
              observed,
            };
          } catch (error) {
            reason = `Publisher index could not be inspected: ${error instanceof Error ? error.message : String(error)}`;
          }
        } else {
          reason = discovered?.startsWith("oci:")
            ? "OCI publisher has no HTTP Helm index in the selection"
            : "Publisher index URL awaits verification";
        }
        return { observed: names.map((name) => ({ repository, name, reason })) };
      }),
    );
    for (const { index, observed } of batch) {
      if (index) indexes.push(index);
      observations.push(...observed);
    }
  }
  return { selectionDate: selection.checkedAt, indexes, observations };
}

export function helmChartPurl(repository: string, name: string): string {
  return `pkg:generic/helm-chart/${repository}/${name}`;
}

export function helmDeprecatedImporter(
  input: HelmEvidence | ((context: ImporterContext) => Promise<HelmEvidence>),
): Importer {
  const indexes =
    typeof input === "function"
      ? Object.entries(APPROVED_PUBLISHERS).map(([repository, origin]) => ({
          repository,
          url: indexUrl(origin),
        }))
      : input.indexes;
  return {
    id: "helm-deprecated",
    ecosystem: "helm-charts",
    provenanceMethod: "upstream",
    description: "Chart deprecations explicitly flagged in Helm publisher indexes",
    sources: indexes.map(({ repository, url }) => ({ title: `${repository} Helm chart index`, url })),
    async import(context) {
      const evidence = typeof input === "function" ? await input(context) : input;
      const rules: DraftRule[] = [];
      const notes: string[] = [];
      const urls = new Map(evidence.indexes.map(({ repository, url }) => [repository, url]));
      for (const { repository, name, newest, affected, successor, reason } of evidence.observations) {
        if (reason) notes.push(`${repository}/${name}: ${reason}`);
        const url = urls.get(repository);
        if (!newest || !affected || !url) continue;
        const latest = affected === "all";
        const purl = helmChartPurl(repository, name);
        rules.push({
          id: `kubernetes.helm-chart.${repository}.${name}.deprecated`,
          ecosystem: "helm-charts",
          purl,
          vers: `vers:semver/${latest ? "*" : [...affected].sort(compareStrictSemver).join("|")}`,
          event: "deprecated",
          severity: "medium",
          confidence: "likely",
          confidenceNote: "The publisher index records the affected chart versions.",
          noDeadline: noDeadline(url, context.now),
          title: `${repository}/${name} Helm chart ${latest ? "is deprecated" : "has deprecated versions"}`,
          summary: latest
            ? `The publisher marks the newest chart version (${newest.version}) deprecated.`
            : "The publisher marks the listed older chart versions deprecated.",
          sources: [
            { title: `${repository} Helm chart index`, url, accessedAt: isoDate(context.now) },
            {
              title: `${repository}/${name} on Artifact Hub`,
              url: `https://artifacthub.io/packages/helm/${repository}/${name}`,
              accessedAt: isoDate(context.now),
            },
          ],
          ...(successor
            ? {
                replacements: [
                  {
                    purl: helmChartPurl(repository, successor),
                    kind: "alternative",
                    name: `${repository}/${successor}`,
                  },
                ],
              }
            : {}),
        });
      }
      return { notes, rules };
    },
  };
}

export const selectedHelmImporter = helmDeprecatedImporter(async (context) => {
  const selection = JSON.parse(readFileSync("tools/importers/selection/helm-top.json", "utf8")) as HelmSelection;
  return collectHelmEvidence(selection, APPROVED_PUBLISHERS, context);
});

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [selectionFile, directory, output] = process.argv.slice(2);
  if (!selectionFile || !directory || !output)
    throw new Error("Usage: helm-deprecated <selection> <recorded publisher index directory> <output>");
  const selection = JSON.parse(readFileSync(selectionFile, "utf8")) as HelmSelection;
  const files = new Map(
    readdirSync(directory)
      .filter((file) => file.endsWith(".yaml"))
      .map((file) => [file.slice(0, -5), join(directory, file)]),
  );
  const approved = Object.fromEntries([...files.keys()].map((name) => [name, selection.repositories[name]]));
  const urls = new Map(
    [...files].flatMap(([name, path]) => {
      const source = selection.repositories[name];
      return source ? [[indexUrl(source), path]] : [];
    }),
  );
  const report = await collectHelmEvidence(selection, approved as Record<string, string>, {
    now: new Date(selection.checkedAt),
    async fetchText(url) {
      const path = urls.get(url);
      if (!path) throw new Error(`Missing locally captured index for ${url}`);
      return readFileSync(path, "utf8");
    },
  });
  writeFileSync(output, `${JSON.stringify(report, null, 2)}\n`);
}
